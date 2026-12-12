#!/usr/bin/env python3
"""Copy Harbor trial outputs into runs/ and router decision records into traces/.

Usage: python3 scripts/collect_runs.py [--jobs jobs] [--configs A B Best] [--ids HELDOUT.md]

For every trial under jobs/<CFG>/<job>/<trial>/ it copies to runs/<CFG>/<task>/<trial>/:
  result.json (Harbor's trial result: reward, timings, exception), agent/pi/sessions/*.jsonl (Pi's
  session: every provider usage object), agent/router/* (Best: decision records and receipts),
  agent/pi.txt (Pi's JSON event log) and verifier/ (test output and reward).
It writes runs/<CFG>/index.json: per task, every attempt and which one counts.

Rerun rule (fixed before the held-out runs, the same for every configuration): an attempt is an
INFRA ERROR if Harbor recorded an exception before the agent made any successful LLM call, or if every
assistant message ended with stopReason "error" (provider error; Pi exits 0 on those, E6).
Only infra errors are rerun. The attempt that counts is the latest one that is not an infra error;
if all are infra errors, the latest attempt counts (and fails).

traces/<CFG>/<task>.jsonl gets one record per routing decision (kind == "decision") from the counted
attempt, parent and sub-task processes alike, each with `task_outcome` joined in.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIMIT_RE = re.compile(r"\b429\b|insufficient_quota|quota exceeded|exceeded your current quota|free quota has been exhausted|rate.?limit", re.I)
_IP = ROOT / "results" / "interrupted_attempts.json"
INTERRUPTED = json.loads(_IP.read_text()) if _IP.exists() else {}
TASK_RE = re.compile(r"[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[0-9]+(?:_[a-z]+)?")


def read_jsonl(p: Path):
    out = []
    for line in p.read_text(errors="replace").splitlines():
        line = line.strip()
        if line:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return out


def assistant_messages(session_files: list[Path]):
    msgs = []
    for f in session_files:
        for e in read_jsonl(f):
            m = e.get("message") if e.get("type") == "message" else None
            if isinstance(m, dict) and m.get("role") == "assistant":
                msgs.append(m)
    return msgs


def reward_of(result: dict) -> float | None:
    vr = result.get("verifier_result") or {}
    rewards = vr.get("rewards") or {}
    if isinstance(rewards, dict) and rewards:
        v = rewards.get("reward", next(iter(rewards.values())))
        return float(v) if v is not None else None
    return None


def classify(trial: Path) -> dict:
    result = json.loads((trial / "result.json").read_text()) if (trial / "result.json").exists() else {}
    sessions = sorted((trial / "agent" / "pi" / "sessions").glob("*.jsonl"))
    msgs = assistant_messages(sessions)
    ok_calls = [m for m in msgs if m.get("stopReason") != "error"]
    exc = result.get("exception_info")
    # A run that ENDS on a provider quota/limit error did not get to finish the task: count it as an
    # infra error (rerun under the same rule for every configuration), like a run with no good call.
    last = msgs[-1] if msgs else {}
    limit_end = last.get("stopReason") == "error" and bool(LIMIT_RE.search(last.get("errorMessage") or ""))
    infra = (exc is not None and not ok_calls) or (msgs and not ok_calls) or (not msgs and exc is not None) or limit_end
    # Runs cut short by our own machine (sleep, network down) are named one by one, with the reason,
    # in results/interrupted_attempts.json: no pattern can tell them from other errors safely.
    interrupted = INTERRUPTED.get(trial.name)
    infra = infra or interrupted is not None
    reward = reward_of(result)
    return {
        "trial": trial.name,
        "task": (result.get("task_name") or trial.name.rsplit("__", 1)[0]).split("/")[-1],
        "reward": reward,
        "passed": reward is not None and reward >= 1.0,
        "infra_error": bool(infra),
        "ended_on_provider_limit": limit_end,
        "interrupted_by_our_machine": interrupted,
        "exception": (exc or {}).get("exception_type") if isinstance(exc, dict) else None,
        "assistant_calls": len(msgs),
        "error_calls": len(msgs) - len(ok_calls),
        "started_at": result.get("started_at"),
        "finished_at": result.get("finished_at"),
        "agent_execution": result.get("agent_execution"),
    }


def secrets() -> list[tuple[str, bytes]]:
    """Key values from .env. An agent can print its environment, and that lands in the session file."""
    env = ROOT / ".env"
    found = re.findall(r"^\s*([A-Z0-9_]+)\s*=\s*([^\s#]+)", env.read_text(), re.M) if env.exists() else []
    return [(k, v.strip("\"'").encode()) for k, v in found if len(v) > 12]


def redact(dest: Path):
    """Replace every known key value in the copied files. The originals stay in jobs/, which git ignores."""
    for f in dest.rglob("*"):
        if not f.is_file():
            continue
        old = new = f.read_bytes()
        for name, value in secrets():
            new = new.replace(value, f"[REDACTED {name}]".encode())
        if new != old:
            f.write_bytes(new)
            print(f"redacted a key in {f.relative_to(dest.parents[2])}")


def copy_trial(trial: Path, dest: Path):
    dest.mkdir(parents=True, exist_ok=True)
    for name in ["result.json", "config.json"]:
        if (trial / name).exists():
            shutil.copy2(trial / name, dest / name)
    for sub in ["agent/pi/sessions", "agent/router", "agent/pacer", "agent/guard", "verifier"]:
        src = trial / sub
        if src.exists():
            shutil.copytree(src, dest / sub, dirs_exist_ok=True)
    if (trial / "agent" / "pi.txt").exists():
        (dest / "agent").mkdir(exist_ok=True)
        shutil.copy2(trial / "agent" / "pi.txt", dest / "agent" / "pi.txt")
    redact(dest)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", default=str(ROOT / "jobs"))
    ap.add_argument("--configs", nargs="+", default=["A", "B", "Best"])
    ap.add_argument("--ids", default=str(ROOT / "HELDOUT.md"))
    ap.add_argument("--runs", default=str(ROOT / "runs"))
    ap.add_argument("--traces", default=str(ROOT / "traces"))
    a = ap.parse_args()
    ids = list(dict.fromkeys(TASK_RE.findall(Path(a.ids).read_text()))) if Path(a.ids).exists() else None

    for cfg in a.configs:
        attempts: dict[str, list[dict]] = {}
        for trial in sorted(Path(a.jobs, cfg).glob("*/*/")):
            if not (trial / "config.json").exists() or not TASK_RE.search(trial.name):
                continue
            info = classify(trial)
            if ids is not None and info["task"] not in ids:
                continue
            info["job"] = trial.parent.name
            attempts.setdefault(info["task"], []).append(info)
            copy_trial(trial, Path(a.runs, cfg, info["task"], trial.name))
        index = {}
        for task, atts in sorted(attempts.items()):
            atts.sort(key=lambda x: x.get("started_at") or "")
            good = [x for x in atts if not x["infra_error"]]
            counted = (good or atts)[-1]
            index[task] = {"counted_trial": counted["trial"], "passed": counted["passed"], "reward": counted["reward"],
                           "attempts": atts}
            if cfg.startswith("Best"):
                out = Path(a.traces, cfg, f"{task}.jsonl")
                out.parent.mkdir(parents=True, exist_ok=True)
                recs = []
                for f in sorted(Path(a.runs, cfg, task, counted["trial"], "agent", "router").glob("router-*.jsonl")):
                    for r in read_jsonl(f):
                        if r.get("kind") in ("decision", "session_start", "subtask_start", "subtask_end", "compaction", "receipt"):
                            r["task_outcome"] = {"task": task, "trial": counted["trial"], "reward": counted["reward"],
                                                 "passed": counted["passed"]}
                            r["source_file"] = f.name
                            recs.append(r)
                recs.sort(key=lambda r: r.get("ts", ""))
                out.write_text("".join(json.dumps(r) + "\n" for r in recs))
        if ids is not None:
            missing = [t for t in ids if t not in index]
            if missing:
                print(f"[{cfg}] MISSING held-out ids: {missing}")
        Path(a.runs, cfg).mkdir(parents=True, exist_ok=True)
        Path(a.runs, cfg, "index.json").write_text(json.dumps(index, indent=2) + "\n")
        print(f"[{cfg}] {len(index)} tasks, {sum(v['passed'] for v in index.values())} passed, "
              f"{sum(len(v['attempts']) for v in index.values())} attempts")


if __name__ == "__main__":
    main()
