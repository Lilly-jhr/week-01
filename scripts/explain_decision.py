#!/usr/bin/env python3
"""Explain one routing decision record: which model ran, why, and what staying would have cost.

Usage: python3 scripts/explain_decision.py traces/Best/<task>.jsonl <call-number | decision_id>
       python3 scripts/explain_decision.py traces/Best/<task>.jsonl --random 5
"""
import json
import random
import sys


def explain(r):
    f = r["engine"]["inputs"] or {}
    e = r["estimate"]
    u = r.get("usage") or {}
    print(f"── {r['decision_id']}  call {r['call']} ({r['trigger']})")
    print(f"   ran: {u.get('model', '?')} (decided {r['to']['model']}, effort {r['to']['effort']}); applied at the next call: {u.get('applied')}")
    print(f"   from {r['from']['tier']}/{r['from']['effort']} → {r['to']['tier']}/{r['to']['effort']}  switched={r['switched']} effort_changed={r['effort_changed']}")
    print(f"   rule: {r['rule']} — {r['reason']}")
    print(f"   engine {r['engine']['name']}: {json.dumps(r['engine']['output'])[:240]}")
    if f:
        print(f"   signals: test_fail_streak={f.get('test_fail_streak')} last_test={f.get('last_test')} cmd_failures={f.get('cmd_failures')} "
              f"region_edits={f.get('max_region_edits')} no_progress={f.get('calls_since_progress')} since_switch={f.get('calls_since_switch')} "
              f"spent=${f.get('spent_usd', 0):.4f} prompt={f.get('prompt_tokens')}")
    s = e["stay"]
    print(f"   estimate next call (~{r['next_prompt_tokens_est']} prompt tokens): STAY on {r['from']['tier']} = ${s['usd']:.6f} "
          f"(warm={s['warm']}, cached {s['cached_tokens']}, uncached {s['uncached_tokens']})")
    if e.get("switch"):
        w = e["switch"]
        pb = e["payback_calls"]
        print(f"                       SWITCH to tier#{w['tier']} = ${w['usd']:.6f} (warm={w['warm']}, cached {w['cached_tokens']}); "
              f"premium ${e['premium_usd']:.6f}, saving/warm call ${e['saving_per_warm_call_usd']:.6f}, payback {pb if pb is None else round(pb, 2)} calls")
    if u:
        print(f"   actual (provider): input {u.get('input')} + cached {u.get('cacheRead')} → cost ${u.get('cost', 0):.6f}; "
              f"hit {0 if not u.get('cache_hit') else round(u['cache_hit'] * 100, 1)}%; estimate error ${r.get('estimate_error_usd') or 0:+.6f}; "
              f"{u.get('duration_ms')} ms; stop {u.get('stop_reason')}")
    print(f"   task outcome: {r.get('task_outcome')}")


recs = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
dec = [r for r in recs if r.get("kind") == "decision"]
if sys.argv[2] == "--random":
    for r in random.sample(dec, min(int(sys.argv[3]), len(dec))):
        explain(r)
else:
    key = sys.argv[2]
    for r in dec:
        if r["decision_id"] == key or (key.isdigit() and r["call"] == int(key) and "-sub" not in r["run_id"]):
            explain(r)
