# E1 — What does a model switch on a warm session cost?

- **Date:** 2026-12-08
- **Setup:** Pi 1.8.0 (container `localhost/trp-pi:1.8.0`), provider `modelstudio` (Alibaba Model Studio, Singapore), thinking off.
- **Task:** the fixture repo (`experiments/fixture`): read files one at a time, run tests, fix a rounding bug.
- **Plan:** start on qwen3.7-flash. After assistant call 4, `pi.setModel(deepseek-v4-pro-0813)`. After call 6, switch back to qwen3.7-flash.
- **Raw data:** `probe.jsonl` (probe extension), `events.jsonl` (Pi JSON stream), `sessions/`.
- **Command:** `experiments/run_probe.sh E1-warm-switch qwen3.7-flash off '<plan>' '<prompt>'`.
- **Table:** reproduce it with `python3 -I experiments/summarize.py experiments/E1-warm-switch`.

| Call | Model | Prompt tokens | Cached | Hit % | Cost (USD, Pi) |
|---|---|---|---|---|---|
| 4 | qwen3.7-flash | 2,032 | 1,536 | 75.6 | 0.000029 |
| **5** | **deepseek-v4-pro-0813** | **2,211** | **0** | **0.0** | **0.003176** |
| 6 | deepseek-v4-pro-0813 | 2,463 | 2,048 | 83.2 | 0.001068 |
| **7** | **qwen3.7-flash** (back) | **2,560** | **1,920** | **75.0** | 0.000036 |
| 11 | qwen3.7-flash | 3,736 | 3,456 | 92.5 | 0.000050 |

## Findings
1. **A switch is a full cache miss on the new model.** Call 5 had 0 cached tokens. Its cost, $0.003176, equals 2,211 × $1.32/M + 65 × $3.96/M, the full uncached price. On the next call, with the new model's cache warm, the cost fell to $0.001068, 3.0× cheaper. That gap is the cache premium the router has to price.
2. **The old model's cache survives a short excursion.** Switching back to Qwen after 2 DeepSeek calls (about 5 s) hit 75% of the prompt. The caches are per model, and a switch does not evict the other model's cache. So a step down back to the previous model within its cache lifetime (see E5) is cheaper than a first switch.
3. **Pi does not change the system prompt or the tool list on a switch.** The `fp_system` and `fp_tools` fingerprints are identical on every request, before and after both switches. Only the `model` field changes. Thinking was off, so no thinking blocks were dropped in this run.
4. **Pi's own prefix is small.** The system prompt plus tools is about 1.5k tokens, of which 1,280 are cacheable. Everything above that is conversation.
5. **Per-call hit rates sit at 75–93%, not about 99%.** The cache seems to cover the previous request's prefix at 128-token or coarser block boundaries and lags one step behind (calls 3 and 4 both cached 1,536). So "warm" should be modelled as roughly the previous prefix rounded down, not the full prompt.

## Answers the brief's question "when does a switch pay?" for this provider
The switch premium on one call is prefix × (target input price − target cache-read price). Here that is 2.2k × (1.32 − 0.132)/M ≈ $0.0026. Staying on Qwen for that call would have cost about $0.00003. Switching up only pays if the stronger model saves more than that premium in later calls or turns a failed task into a pass. That premium grows linearly with prefix length: at a 60k prefix it is about $0.071 per switch.
