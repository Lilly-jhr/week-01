# E5: How long does Model Studio's implicit cache stay warm?

- **Date:** 2026-12-08, 13:49–14:15 UTC
- **Setup:** direct calls to Alibaba Model Studio (Singapore), OpenAI-compatible endpoint, with `enable_thinking: false` and `max_tokens: 8`. Pi is not involved, so the gap is controlled exactly.
- **Method:**
  - Each run builds a prompt of about 9–11k tokens from a fresh random nonce, so the prompt has never been cached.
  - It sends the prompt, waits a set idle gap, then sends it again.
  - It records `usage.prompt_tokens_details.cached_tokens` on the second call.
  - Every (model, gap) pair runs in its own thread, so all gaps start together.
- **Command:**
  - `python3 -I experiments/E5-cache-ttl/ttl_probe.py` runs the defaults: both models, gaps 10/60/180/300/420/600 s.
  - The second pass was `ttl_probe.py qwen3.7-flash 210 240 270` and `ttl_probe.py deepseek-v4-pro-0813 900 1200 1800`.
- **Raw data:** `results.jsonl`, one line per pair.

| Model | Idle gap (s, measured) | Prompt tokens | Cached on the 2nd call | Warm? |
|---|---|---|---|---|
| qwen3.7-flash | 12 | 10,887 | 10,880 | yes |
| qwen3.7-flash | 62 | 10,888 | 10,880 | yes |
| qwen3.7-flash | 184 | 10,888 | 10,880 | yes |
| qwen3.7-flash | 214 | 10,887 | 0 | **no** |
| qwen3.7-flash | 242 / 272 / 303 / 422 / 604 | ~10,886 | 0 | no |
| deepseek-v4-pro-0813 | 13 / 64 / 184 / 303 / 424 / 603 | ~9,126 | 8,960 | yes |
| deepseek-v4-pro-0813 | 905 | 9,124 | 8,960 | **yes** |
| deepseek-v4-pro-0813 | 1200 / 1800 | — | — | not measured; the session reloaded before these pairs finished |

## Findings
1. **The cache lifetime differs by model on the same provider.**
   - qwen3.7-flash: still warm after 184 s idle, cold after 214 s. Its lifetime is between 3 and 3.5 minutes. One pair per gap, so this is a single observation, not a distribution.
   - deepseek-v4-pro-0813: still warm after 905 s (15 min). The upper bound is unknown.
2. **A warm cache covers nearly the whole prompt.** About 99.9% of the Qwen prompt and 98% of the DeepSeek prompt were cached, rounded down to 128-token blocks. That matches E0. In a real Pi session the hit rate is lower (75–93% in E1), because each request adds new turns past the cached prefix.
3. **Cold means fully cold.** Past the lifetime the second call cached 0 tokens. We saw no partial decay.

## What this means for the router
- **A single provider-wide TTL is wrong.** The warm/cold estimator needs a TTL for each model: 180 s for qwen3.7-flash (with a margin below the 184 s observation) and at least 900 s for deepseek-v4-pro-0813. `policy.yaml` R-NOSWITCH-WARM and R-STEPDOWN must read this per-model table.
- **After a long tool call the cheap model is often cold.** A test run or build longer than about 3 minutes leaves the Qwen cache cold. The next Qwen call then pays the uncached price anyway, so that moment is a cheap time to switch model (R-STEPDOWN's "idle beyond TTL" condition).
- **A step up to DeepSeek and back keeps both caches.** E1 showed that a switch does not evict the other model's cache. With a 3-minute Qwen lifetime, the "back" switch is warm only if the DeepSeek excursion takes under about 3 minutes of wall time.

## Limits
- One pair per (model, gap). The boundary between 184 and 214 s could move under load, at other times of day, or in other regions.
- Only the two models used most were measured. deepseek-v4.1-flash, qwen4-max and kimi-k2.7-code are unmeasured, and the router treats their TTL as unknown, assuming 180 s.
- These were direct API calls. Pi sends the same OpenAI-compatible request, so we expect the same behaviour, but that is inferred, not tested.
