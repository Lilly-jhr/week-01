"""List models visible to the DashScope (Singapore) key. Reads the key from .env; never prints it."""
import json, sys, urllib.request
from pathlib import Path
root = Path(__file__).resolve().parents[2]
key = next(l.split("=", 1)[1].strip() for l in (root / ".env").read_text().splitlines() if l.startswith("DASHSCOPE_API_KEY="))
req = urllib.request.Request("https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models", headers={"Authorization": f"Bearer {key}"})
try:
    data = json.load(urllib.request.urlopen(req, timeout=30))
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read()[:500].decode()); sys.exit(1)
ids = sorted(m["id"] for m in data.get("data", []))
print(len(ids), "models")
want = ["qwen3.7-flash", "qwen3.7-plus", "qwen3.8-flash", "qwen4-max", "deepseek-v4.1-flash", "deepseek-v4-pro-0813", "deepseek-v4-pro", "kimi-k2.7-code", "kimi-k3", "glm-5.3"]
for w in want:
    print(f"  {w:24s} {'yes' if w in ids else 'NO'}")
print("coder/flash/deepseek/kimi/glm ids:", [i for i in ids if any(k in i for k in ("coder", "flash", "deepseek", "kimi", "glm"))])
