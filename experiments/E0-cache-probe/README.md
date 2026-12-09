# E0 — Do the pool candidates report prompt-cache hits?

- **Date:** 2026-12-08
- **Provider:** Alibaba Cloud Model Studio, Singapore, OpenAI-compatible endpoint (`dashscope-intl.aliyuncs.com/compatible-mode/v1`)
- **Script:** `cache_probe.py`. Raw usage objects are in `results.jsonl`.
- **Method:** for each model, send the same prompt 3 times, 3 s apart. The prompt is a synthetic ~9–11k-token "repo dump" system prompt plus a one-line user turn, with a fresh nonce at the start so call 1 cannot hit an older cache. Thinking was off and output was capped at 16 tokens.

## Result

| Model | Prompt tokens | Call 1 cached | Call 2 cached | Call 3 cached | Hit rate on repeat |
|---|---|---|---|---|---|
| qwen3.7-flash | 10,896 | 0 | 10,880 | 10,880 | 99.9% |
| qwen4-max | 10,905 | 0 | 10,752 | 10,752 | 98.6% |
| deepseek-v4-pro-0813 | 9,134 | 0 | 8,960 | 8,960 | 98.1% |
| deepseek-v4.1-flash | 9,136 | 0 | 9,088 | 9,088 | 99.5% |
| kimi-k2.7-code | 9,143 | 0 | 9,088 | 9,088 | 99.4% |

## Findings

1. **Implicit caching works on every candidate and is reported in `usage.prompt_tokens_details.cached_tokens`.** That is the field Pi's `openai-completions` client reads into `usage.cacheRead`. The cache was already warm 3 s after the first call.
2. **No cache-write field is reported.** Implicit caching has no write premium: call 1 is billed as ordinary input. So the "switch" cost on this provider is the new model's full uncached input price on the whole prefix, not 1.25×.
3. **Cached counts are rounded down to multiples of 128 tokens** (10,880 = 85×128, 8,960 = 70×128, and so on). A small uncached tail of up to about 1.7% remains on every call, so a "fully warm" estimate slightly overstates the hit.
4. **The same text is 16% fewer tokens on DeepSeek and Kimi than on Qwen** (9,134 vs 10,896). A switch estimate that reuses the current model's prefix token count for the target model is off by that ratio. The estimator needs a per-model tokenizer ratio, or must treat the prefix size as approximate.
5. Latency per call was 1.8–4.8 s with no visible speed-up from cache hits at this prompt size.

## What this does not show yet
- Cache lifetime: how long until a cold miss. That is covered by E1 and the idle-gap test.
- Behaviour inside Pi: tool calls, growing history, model switches. That is E1–E4.
