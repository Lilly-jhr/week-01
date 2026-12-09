# E2 — Does changing only the reasoning effort keep the cache?

- **Date:** 2026-12-08
- **Setup:** Pi 1.8.0, `modelstudio/qwen3.7-flash`, the same fixture task as E1.
- **Plan:** thinking `off`, then `high` after call 3, then `off` again after call 6. The model is never changed.
- **Data:** `probe.jsonl`. The `request` records capture the outgoing thinking parameters.

| Call | Thinking | Request params | Prompt | Cached | Hit % |
|---|---|---|---|---|---|
| 3 | off | `enable_thinking:false` | 1,812 | 1,536 | 84.8 |
| **4** | **high** | `enable_thinking:true, reasoning_effort:"high"` | 1,973 | **1,536** | 77.9 |
| 5 | high | same | 2,122 | 1,920 | 90.5 |
| **7** | **off** | `enable_thinking:false` | 2,477 | **2,176** | 87.8 |

## Findings
1. **On this provider, changing effort does not break the cache.** The first call after each change hit the same cached prefix as before it. The thinking parameters are top-level request fields, not part of the cached prompt. That is unlike Anthropic, whose docs say changing thinking parameters invalidates cached message prefixes ("Prompt caching prices A"). So effort is a cache-safe lever here, and the router should prefer an effort change over a model change when either would do. This matches OpenRouter's reasoning ("Auto routers").
2. **Open question: 0 reasoning tokens were reported at `high`.** Pi sent `enable_thinking:true` and `reasoning_effort:"high"`, yet every response reported `reasoning: 0`. Either qwen3.7-flash chose not to think on these short tool steps, or Pi does not map DashScope's reasoning token count. To be checked before the router relies on effort as a quality lever.
3. Call 1 already had 1,280 cached tokens. The identical Pi system prompt and tools prefix from an earlier session was still warm. So **a new session or sub-task is not necessarily cold**: the shared Pi prefix can stay cached across sessions on the same model.
