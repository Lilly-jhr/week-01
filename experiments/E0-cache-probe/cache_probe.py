"""E0: does each candidate model report prompt-cache hits in its usage block?

For each model: send the same ~5k-token prompt 3 times (a fresh nonce at the very start makes call 1 a
guaranteed miss), a few seconds apart, and record the raw `usage` object the provider returns.
Key is read from .env and never printed. Output: results.jsonl next to this file.
Usage: python3 -I cache_probe.py [model ...]
"""
import json, sys, time, uuid, urllib.request, urllib.error
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
KEY = next(l.split("=", 1)[1].strip() for l in (ROOT / ".env").read_text().splitlines()
           if l.startswith("DASHSCOPE_API_KEY="))
MODELS = sys.argv[1:] or ["qwen3.7-flash", "deepseek-v4-pro-0813", "deepseek-v4.1-flash", "qwen4-max", "kimi-k2.7-code"]


def prefix(nonce: str) -> str:
    # Deterministic filler that looks like a repo dump, ~5k tokens, nonce first so call 1 cannot hit an old cache.
    lines = [f"# session {nonce}", "You are a coding agent. Below is the repository context."]
    for i in range(220):
        lines.append(f"def handler_{i}(request, ledger, amount_cents={i * 7}):\n"
                     f"    \"\"\"Apply payment {i} to the ledger and return the new balance.\"\"\"\n"
                     f"    return ledger.apply(request.account_id, amount_cents)")
    return "\n".join(lines)


def call(model: str, system: str, question: str) -> dict:
    body = {"model": model, "max_tokens": 16, "enable_thinking": False,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": question}]}
    req = urllib.request.Request(f"{BASE}/chat/completions", data=json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    t0 = time.time()
    try:
        resp = json.load(urllib.request.urlopen(req, timeout=120))
        return {"ok": True, "latency_s": round(time.time() - t0, 2), "usage": resp.get("usage"),
                "served_model": resp.get("model")}
    except urllib.error.HTTPError as e:
        return {"ok": False, "latency_s": round(time.time() - t0, 2), "http": e.code, "error": e.read()[:400].decode()}


def main() -> None:
    out = (HERE / "results.jsonl").open("a")
    for model in MODELS:
        nonce = uuid.uuid4().hex[:12]
        system = prefix(nonce)
        for n in (1, 2, 3):
            r = call(model, system, f"Reply with the word OK. (call {n})")
            rec = {"ts": datetime.now(timezone.utc).isoformat(), "experiment": "E0", "model": model,
                   "nonce": nonce, "call": n, **r}
            out.write(json.dumps(rec) + "\n"); out.flush()
            u = r.get("usage") or {}
            cached = (u.get("prompt_tokens_details") or {}).get("cached_tokens")
            print(f"{model:24s} call {n}: ok={r['ok']} prompt={u.get('prompt_tokens')} cached={cached} "
                  f"latency={r['latency_s']}s {'' if r['ok'] else r.get('error', '')[:160]}")
            if not r["ok"]:
                break
            time.sleep(3)


if __name__ == "__main__":
    main()
