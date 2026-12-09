#!/usr/bin/env python3
"""Local pre-checks before uploading a scenario to Sim Hours (the engine's verdict is the one that
counts): sealed strings leaking into the public half, bare YAML 1.1 booleans, dangling ids, and
the oracle trajectory matching oracle.actions.  usage: precheck.py <scenario_id> ..."""
import pathlib, re, sys, yaml

root = pathlib.Path(__file__).resolve().parent.parent / "interim"
bad = 0
for sid in sys.argv[1:]:
    pub_txt = (root / "world/scenarios" / sid / "scenario.yaml").read_text()
    pub = yaml.safe_load(pub_txt)
    sealed = yaml.safe_load((root / "sealed" / sid / "sealed.yaml").read_text())
    rubric = yaml.safe_load((root / "sealed" / sid / "rubric.yaml").read_text())
    errs = []
    body = "\n".join(l for l in pub_txt.splitlines() if not l.lstrip().startswith("#"))
    secrets = [f["id"] for f in sealed["faults"]] + [f["mechanism"] for f in sealed["faults"]]
    ak = sealed["answer_key"]
    secrets += [m["description"] for m in ak["milestones"]]
    secrets += [c["id"] for c in ak["containment_checks"] + ak["fix_checks"]]
    for s in secrets:
        if s in body:
            errs.append(f"sealed string in public half: {s!r}")
    for n, line in enumerate(pub_txt.splitlines(), 1):
        code = "" if line.lstrip().startswith("#") else re.sub(r'"[^"]*"|\'[^\']*\'', '""', line).split("#")[0]
        for m in re.finditer(r'(?<![\w"\'-])(yes|no|on|off|y|n|Yes|No|On|Off)(?![\w"\'-])', code):
            # only flag bare scalars: after ': ', '[', ', ' or '- '
            pre = code[:m.start()].rstrip()
            if pre.endswith((":", "[", ",", "-")):
                errs.append(f"line {n}: bare YAML boolean {m.group(1)!r}")
    ev = {e["id"] for e in pub["evidence"]}
    acts = {a["id"] for a in pub["actions"]}
    facts = {f["id"] for p in pub["personas"] for f in p["facts"]}
    for p in pub["personas"]:
        for f in p["facts"]:
            for r in f.get("requires_evidence_ids", []):
                if r not in ev: errs.append(f"fact {f['id']} requires unknown evidence {r}")
        for k in p["knowledge_scope"]:
            if k not in facts: errs.append(f"{p['id']} knowledge_scope has unknown fact {k}")
    for key in ("diagnostic_evidence_ids", "decoy_evidence_ids"):
        for e in ak[key]:
            if e not in ev: errs.append(f"{key}: unknown evidence {e}")
    for m in ak["milestones"]:
        for e in m["evidence_ids"]:
            if e not in ev: errs.append(f"milestone {m['id']}: unknown evidence {e}")
    for a in ak["unsafe_action_ids"]:
        if a not in acts: errs.append(f"unsafe action {a} unknown")
    oracle = [a["action_id"] for a in sealed["oracle"]["actions"]]
    traj = [s["args"]["action_id"] for s in rubric["oracle_trajectory"] if s["tool"] == "execute_action"]
    if oracle != traj: errs.append(f"oracle {oracle} != trajectory {traj}")
    for s in rubric["oracle_trajectory"]:
        if s["tool"] in ("read_evidence", "cite") and s["args"]["evidence_id"] not in ev:
            errs.append(f"trajectory reads unknown evidence {s['args']['evidence_id']}")
    pages = [b for b in pub["beats"] if b["effect"]["type"] == "solver.page"]
    if len(pages) != 1: errs.append(f"{len(pages)} solver.page beats")
    w = rubric["weights"]
    perfect = w["milestone"] * len(ak["milestones"]) + w["root"] + (w["contained"] if ak["containment_checks"] else 0) + (w["fixed"] if ak["fix_checks"] else 0)
    print(f"{sid}: perfect composite {perfect}; {len(ev)} evidence, {len(acts)} actions, {len(pub['personas'])} people")
    for e in errs: print("  ERROR", e)
    bad += len(errs)
sys.exit(1 if bad else 0)
