"""Print a probe.jsonl log as a per-call table. Usage: python3 -I experiments/summarize.py <exp-dir>"""
import json, sys
from pathlib import Path

recs = [json.loads(l) for l in (Path(sys.argv[1]) / "probe.jsonl").read_text().splitlines() if l.strip()]
last_req = {}
print(f"{'call':>4} {'model':24} {'think':6} {'prompt':>7} {'input':>7} {'cRead':>7} {'cWrite':>6} {'hit%':>6} "
      f"{'out':>5} {'cost$':>9} {'ms':>6}  fp_system/fp_tools  note")
for r in recs:
    ev = r["ev"]
    if ev == "request":
        last_req = r
    elif ev == "assistant":
        u = r["usage"]
        inp, cr, cw = u.get("input") or 0, u.get("cacheRead") or 0, u.get("cacheWrite") or 0
        prompt = inp + cr + cw
        hit = 100 * cr / prompt if prompt else 0
        print(f"{r['call']:>4} {str(r['model']):24} {str(r['thinking']):6} {prompt:>7} {inp:>7} {cr:>7} {cw:>6} "
              f"{hit:>6.1f} {u.get('output') or 0:>5} {(u.get('cost') or 0):>9.6f} {r.get('duration_ms') or 0:>6}  "
              f"{last_req.get('fp_system')}/{last_req.get('fp_tools')}  {r.get('stop')} {r.get('error') or ''}")
    elif ev in ("action", "model_select", "thinking_select", "session_compact", "compact_done", "compact_error",
                "cache_warming_decision", "session_start"):
        extra = {k: v for k, v in r.items() if k not in ("ts", "t_ms", "ev", "plan")}
        print(f"     -- {ev}: {extra}")
