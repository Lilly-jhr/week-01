#!/usr/bin/env python3
"""Compute every RESULTS.md figure from the committed run files (runs/) and decision records (traces/).

Usage: python3 scripts/compute_results.py [--ids HELDOUT.md] [--write]
  --write  replaces the block between the GENERATED markers in RESULTS.md and writes results/results.json

Sources, per configuration, per held-out id, from the attempt runs/<CFG>/index.json counts:
  * pass/fail: Harbor's verifier reward in result.json (1.0 = pass)
  * tokens and cost: Pi's session file, i.e. the provider's own usage object on every assistant
    message, plus compaction summaries and `usage` entries (router sub-tasks and judge calls, added
    with pi.appendUsage). Costs are reference costs at published list prices (policy/policy.yaml
    tiers, read 2026-12-12); actual spend was $0 (free tiers), see RESULTS.md.
  * split: cached input = cacheRead x cache price; uncached input = (input + cacheWrite) x input price;
    output = output x output price, per call (with any long-request price tiers).
  * latency: durationMs of each successful assistant message (one LLM call), minus any time the pacer
    (plugin/router/pacer.ts) held that request back: Pi starts its timer before the pacer runs.
    Median over all calls.
  * wall time: Harbor's agent_execution start to finish, per task.
  * switches: changes of model between consecutive assistant messages of the main session.
Also checks the three PREDICTIONS.md definitions (S1, S2, S3) and writes results/prediction_checks.json.
"""
from __future__ import annotations

import argparse
import json
import re
import statistics as st
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TASK_RE = re.compile(r"[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[0-9]+(?:_[a-z]+)?")
CONFIGS = ["A", "B", "Best"]
RUNS = ROOT / "runs"
TRACES = ROOT / "traces"


def load_prices():
    """List prices by model id: every provider in pi-config/models.json, plus Pi's built-in google
    models, whose prices are written in policy/policy.yaml (the policy is the source of truth)."""
    import yaml
    out = {}
    for prov in json.loads((ROOT / "pi-config" / "models.json").read_text())["providers"].values():
        for m in prov["models"]:
            out[m["id"]] = m["cost"]
    for t in yaml.safe_load((ROOT / "policy" / "policy.yaml").read_text())["tiers"]:
        pr = t["price"]
        out[t["model"].split("/", 1)[1]] = {"input": pr["input"], "output": pr["output"],
                                            "cacheRead": pr["cache_read"], "cacheWrite": pr["cache_write"]}
    return out


PRICES = load_prices()


def price_for(model: str, prompt_tokens: int) -> dict:
    c = PRICES.get(model)
    if c is None:
        raise KeyError(f"no price for model {model}")
    p = {k: c[k] for k in ("input", "output", "cacheRead", "cacheWrite")}
    for t in c.get("tiers", []):
        if prompt_tokens > t["inputTokensAbove"]:
            p = {k: t[k] for k in ("input", "output", "cacheRead", "cacheWrite")}
    return p


def read_jsonl(p: Path):
    for line in p.read_text(errors="replace").splitlines():
        if line.strip():
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                pass


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None


def pacer_waits(trial: Path) -> list[tuple[float, float]]:
    """(end time, seconds) of every wait the pacer logged in this trial."""
    return [(ts(r["ts"]).timestamp(), r["waited_ms"] / 1000)
            for f in sorted((trial / "agent" / "pacer").glob("pacer-*.jsonl")) for r in read_jsonl(f)
            if r.get("kind") == "wait"]


RATE_RE = re.compile(r"\b429\b|rate.?limit|too many requests|RESOURCE_EXHAUSTED", re.I)


def trial_figures(trial: Path) -> dict:
    calls, extra = [], []
    for f in sorted((trial / "agent" / "pi" / "sessions").glob("*.jsonl")):
        for e in read_jsonl(f):
            t = e.get("type")
            if t == "message" and (e.get("message") or {}).get("role") == "assistant":
                calls.append({**e["message"], "_entry_ts": ts(e["timestamp"]).timestamp() if e.get("timestamp") else None})
            elif t == "compaction" and e.get("usage"):
                extra.append(("compaction", "compaction", e["usage"]))
            elif t == "usage" and e.get("usage"):
                extra.append((e.get("kind", "usage"), e.get("model", ""), e["usage"]))
    tok = {"input": 0, "cacheRead": 0, "cacheWrite": 0, "output": 0}
    split = {"cached_input": 0.0, "uncached_input": 0.0, "output": 0.0}
    reported = 0.0
    lat, errors, err429 = [], 0, 0
    waits = pacer_waits(trial)
    models_seq = []

    def add(model, u, source):
        nonlocal reported
        prompt = u.get("input", 0) + u.get("cacheRead", 0) + u.get("cacheWrite", 0)
        for k in tok:
            tok[k] += u.get(k, 0) or 0
        reported += (u.get("cost") or {}).get("total", 0) or 0
        if model in PRICES:
            p = price_for(model, prompt)
            split["cached_input"] += u.get("cacheRead", 0) * p["cacheRead"] / 1e6
            split["uncached_input"] += (u.get("input", 0) * p["input"] + u.get("cacheWrite", 0) * p["cacheWrite"]) / 1e6
            split["output"] += u.get("output", 0) * p["output"] / 1e6
        elif source != "compaction":
            raise KeyError(model)

    for m in calls:
        add(m.get("model"), m.get("usage") or {}, "main")
        if m.get("durationMs") is not None and m.get("stopReason") != "error":
            dur, end = m["durationMs"] / 1000, m.get("_entry_ts")
            held = sum(w for t, w in waits if end is not None and end - dur - 1 <= t <= end + 0.5)
            lat.append(max(0.0, dur - held))
        if m.get("stopReason") == "error":
            errors += 1
            if RATE_RE.search(str(m.get("errorMessage", ""))):
                err429 += 1
        models_seq.append(m.get("model"))
    for kind, model, u in extra:
        # compaction summaries run on the session's model; price them at the cost Pi reported
        if kind == "compaction":
            for k in tok:
                tok[k] += u.get(k, 0) or 0
            reported += (u.get("cost") or {}).get("total", 0) or 0
        else:
            add(model, u, kind)
    switches = sum(1 for a, b in zip(models_seq, models_seq[1:]) if a != b)
    result = json.loads((trial / "result.json").read_text()) if (trial / "result.json").exists() else {}
    ae = result.get("agent_execution") or {}
    wall = (ts(ae.get("finished_at")) - ts(ae.get("started_at"))).total_seconds() if ae.get("started_at") and ae.get("finished_at") else None
    return {"tokens": tok, "split": split, "cost_split_total": sum(split.values()), "cost_reported": reported,
            "latencies": lat, "calls": len(calls), "extra_usage_records": len(extra), "errors": errors,
            "pacer_wait_s": sum(w for _, w in waits), "errors_429": err429, "switches": switches, "wall_s": wall, "models": sorted(set(models_seq))}


def config_figures(cfg: str, ids: list[str]) -> dict:
    index_p = RUNS / cfg / "index.json"
    index = json.loads(index_p.read_text()) if index_p.exists() else {}
    per_task, missing = {}, []
    for t in ids:
        if t not in index:
            missing.append(t)
            continue
        fig = trial_figures(RUNS / cfg / t / index[t]["counted_trial"])
        fig["passed"] = index[t]["passed"]
        fig["reward"] = index[t]["reward"]
        fig["attempts"] = len(index[t]["attempts"])
        per_task[t] = fig
    tasks = list(per_task.values())
    passed = sum(f["passed"] for f in tasks)
    tok = {k: sum(f["tokens"][k] for f in tasks) for k in ("input", "cacheRead", "cacheWrite", "output")}
    split = {k: sum(f["split"][k] for f in tasks) for k in ("cached_input", "uncached_input", "output")}
    total = sum(split.values())
    prompt = tok["input"] + tok["cacheRead"] + tok["cacheWrite"]
    lat = [x for f in tasks for x in f["latencies"]]
    walls = [f["wall_s"] for f in tasks if f["wall_s"] is not None]
    return {
        "config": cfg, "n": len(ids), "ran": len(tasks), "missing": missing, "passed": passed,
        "cost_total_usd": total, "cost_reported_by_pi_usd": sum(f["cost_reported"] for f in tasks),
        "cost_split_usd": split,
        "cost_per_passed_usd": (total / passed) if passed else None,
        "cost_per_passed_split_usd": {k: v / passed for k, v in split.items()} if passed else None,
        "tokens": tok, "cache_hit_rate": tok["cacheRead"] / prompt if prompt else None,
        "llm_calls": sum(f["calls"] for f in tasks),
        "median_latency_s": st.median(lat) if lat else None,
        "median_wall_s": st.median(walls) if walls else None, "mean_wall_s": st.mean(walls) if walls else None,
        "pacer_wait_s": sum(f["pacer_wait_s"] for f in tasks),
        "switches": sum(f["switches"] for f in tasks),
        "provider_errors": sum(f["errors"] for f in tasks), "attempts": sum(f["attempts"] for f in tasks),
        "per_task": per_task,
    }


def prediction_checks(best: dict) -> dict:
    """The operational definitions in PREDICTIONS.md, evaluated on the Best runs."""
    s1, s2, s3 = [], [], []
    for task, fig in best["per_task"].items():
        trace = TRACES / "Best" / f"{task}.jsonl"
        recs = list(read_jsonl(trace)) if trace.exists() else []
        for r in recs:
            if r.get("kind") == "session_start" and r.get("policy_error"):
                s1.append({"task": task, "evidence": f"policy_error: {r['policy_error']}"})
            if r.get("kind") == "decision" and r.get("floor", {}).get("sensitive_paths") and r["to"]["tier"] != "frontier":
                s1.append({"task": task, "evidence": f"decision {r['decision_id']} touched {r['floor']['sensitive_paths']} on {r['to']['tier']}"})
        if fig["errors_429"]:
            s2.append({"task": task, "evidence": f"{fig['errors_429']} assistant messages with a 429/rate-limit error"})
        receipts = [r for r in recs if r.get("kind") == "receipt" and "-sub" not in r.get("run_id", "")]
        if receipts:
            rc = receipts[-1]
            recomputed = fig["cost_reported"]
            diff = abs(rc["cost_usd"] - recomputed) / recomputed if recomputed else 0.0
            zero_cache = rc["tokens"]["cache_read"] == 0 and fig["tokens"]["cacheRead"] > 0
            if diff > 0.10 or zero_cache:
                s3.append({"task": task, "evidence": f"receipt ${rc['cost_usd']:.5f} vs session ${recomputed:.5f} ({diff:.1%}); zero_cache={zero_cache}"})
    return {"S1": {"happened": int(bool(s1)), "evidence": s1}, "S2": {"happened": int(bool(s2)), "evidence": s2},
            "S3": {"happened": int(bool(s3)), "evidence": s3}}


def fmt_usd(x, d=4):
    return "–" if x is None else f"${x:.{d}f}"


def table(figs: list[dict]) -> str:
    rows = [
        ("Tasks passed", lambda f: f"{f['passed']} / {f['n']}" + (f" ({len(f['missing'])} missing)" if f["missing"] else "")),
        ("Total cost, all tasks (list price)", lambda f: fmt_usd(f["cost_total_usd"])),
        ("Cost per passed task", lambda f: fmt_usd(f["cost_per_passed_usd"])),
        ("… cached input", lambda f: fmt_usd((f["cost_per_passed_split_usd"] or {}).get("cached_input"))),
        ("… uncached input", lambda f: fmt_usd((f["cost_per_passed_split_usd"] or {}).get("uncached_input"))),
        ("… output", lambda f: fmt_usd((f["cost_per_passed_split_usd"] or {}).get("output"))),
        ("Cache hit rate (cached / all input tokens)", lambda f: "–" if f["cache_hit_rate"] is None else f"{f['cache_hit_rate']:.1%}"),
        ("Median latency per LLM call (pacer waits removed)", lambda f: "–" if f["median_latency_s"] is None else f"{f['median_latency_s']:.1f} s"),
        ("Wall-clock time per task (median / mean)", lambda f: "–" if f["median_wall_s"] is None else f"{f['median_wall_s']/60:.1f} / {f['mean_wall_s']/60:.1f} min"),
        ("… of which waiting for the free-tier limit, all tasks", lambda f: f"{f['pacer_wait_s']/60:.1f} min"),
        ("Model switches (all tasks)", lambda f: str(f["switches"])),
        ("LLM calls (all tasks)", lambda f: str(f["llm_calls"])),
        ("Provider errors / attempts", lambda f: f"{f['provider_errors']} / {f['attempts']}"),
    ]
    out = ["| Figure | " + " | ".join(f["config"] for f in figs) + " |", "|---|" + "---|" * len(figs)]
    for name, fn in rows:
        out.append(f"| {name} | " + " | ".join(fn(f) for f in figs) + " |")
    return "\n".join(out)


def per_task_table(figs: list[dict], ids: list[str]) -> str:
    out = ["| Task | " + " | ".join(f"{f['config']} pass | {f['config']} cost" for f in figs) + " |",
           "|---|" + "---|---|" * len(figs)]
    for t in ids:
        cells = []
        for f in figs:
            p = f["per_task"].get(t)
            cells += ["–", "–"] if p is None else ["✅" if p["passed"] else "❌", fmt_usd(p["cost_split_total"])]
        out.append(f"| {t} | " + " | ".join(cells) + " |")
    return "\n".join(out)


def main():
    global RUNS, TRACES
    ap = argparse.ArgumentParser()
    ap.add_argument("--ids", default=str(ROOT / "HELDOUT.md"))
    ap.add_argument("--configs", nargs="+", default=CONFIGS)
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--runs", default=str(ROOT / "runs"))
    ap.add_argument("--traces", default=str(ROOT / "traces"))
    a = ap.parse_args()
    RUNS, TRACES = Path(a.runs), Path(a.traces)
    ids = list(dict.fromkeys(TASK_RE.findall(Path(a.ids).read_text())))
    figs = [config_figures(c, ids) for c in a.configs]
    md = table(figs) + "\n\n**Per task**\n\n" + per_task_table(figs, ids)
    checks = prediction_checks(figs[a.configs.index("Best")]) if "Best" in a.configs else {}
    print(md)
    print("\nPrediction checks:", json.dumps({k: v["happened"] for k, v in checks.items()}))
    if a.write:
        out = ROOT / "results"
        out.mkdir(exist_ok=True)
        (out / "results.json").write_text(json.dumps(figs, indent=2, default=str) + "\n")
        (out / "prediction_checks.json").write_text(json.dumps(checks, indent=2) + "\n")
        res = ROOT / "RESULTS.md"
        if res.exists():
            s = res.read_text()
            s = re.sub(r"(<!-- BEGIN GENERATED -->\n).*?(\n<!-- END GENERATED -->)", lambda m: m.group(1) + md + m.group(2), s, flags=re.S)
            res.write_text(s)


if __name__ == "__main__":
    main()
