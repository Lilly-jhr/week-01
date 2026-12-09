"""E5: how long does Model Studio's implicit cache stay warm after the last request?

For each (model, idle gap): send a fresh-nonce ~9-11k-token prompt, wait <gap> seconds, send it again, and
record the cached tokens on the second call. All pairs run in parallel threads. Key read from .env, never printed.
Output: results.jsonl next to this file.
Usage: python3 -I ttl_probe.py                       (default models and gaps)
       python3 -I ttl_probe.py <m1,m2> <gap> <gap> ...  (chosen models, two or more gaps)
"""
import json, sys, threading, time, uuid, urllib.request, urllib.error
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
KEY = next(l.split("=", 1)[1].strip() for l in (ROOT / ".env").read_text().splitlines()
           if l.startswith("DASHSCOPE_API_KEY="))
MODELS = (sys.argv[1].split(",") if len(sys.argv) > 2 else ["qwen3.7-flash", "deepseek-v4-pro-0813"])
GAPS = [int(g) for g in (sys.argv[2:] if len(sys.argv) > 2 else (sys.argv[1:] or ["10", "60", "180", "300", "420", "600"]))]
lock = threading.Lock()
out = (HERE / "results.jsonl").open("a")


def prefix(nonce: str) -> str:
    lines = [f"# session {nonce}", "You are a coding agent. Below is the repository context."]
    for i in range(220):
        lines.append(f"def handler_{i}(request, ledger, amount_cents={i * 7}):\n"
                     f"    \"\"\"Apply payment {i} to the ledger and return the new balance.\"\"\"\n"
                     f"    return ledger.apply(request.account_id, amount_cents)")
    return "\n".join(lines)


def call(model, system):
    body = {"model": model, "max_tokens": 8, "enable_thinking": False,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": "Reply OK."}]}
    req = urllib.request.Request(f"{BASE}/chat/completions", data=json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    try:
        u = json.load(urllib.request.urlopen(req, timeout=120)).get("usage", {})
        return u.get("prompt_tokens"), (u.get("prompt_tokens_details") or {}).get("cached_tokens"), None
    except urllib.error.HTTPError as e:
        return None, None, f"HTTP {e.code} {e.read()[:200].decode()}"


def pair(model, gap):
    system = prefix(uuid.uuid4().hex[:12])
    p1, c1, e1 = call(model, system)
    t1 = time.time()
    time.sleep(gap)
    p2, c2, e2 = call(model, system)
    rec = {"ts": datetime.now(timezone.utc).isoformat(), "experiment": "E5", "model": model, "gap_s": gap,
           "actual_gap_s": round(time.time() - t1, 1), "prompt": p1, "cached_first": c1, "cached_second": c2,
           "error": e1 or e2}
    with lock:
        out.write(json.dumps(rec) + "\n"); out.flush()
        print(json.dumps(rec), flush=True)


threads = [threading.Thread(target=pair, args=(m, g)) for m in MODELS for g in GAPS]
for t in threads: t.start()
for t in threads: t.join()
