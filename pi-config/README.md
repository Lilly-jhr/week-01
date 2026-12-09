# Pi model configuration (pool)

`models.json` adds the `modelstudio` provider: Alibaba Model Studio, Singapore region, OpenAI-compatible
endpoint. The key is read from the `DASHSCOPE_API_KEY` environment variable and is never stored here.

Prices are USD per million tokens, list prices taken from the Model Studio pricing and context-cache pages
on 2026-12-08:

| Model | Input | Output | Cache read | Notes |
|---|---|---|---|---|
| qwen3.7-flash | 0.03 / 0.10 / 0.20 | 0.13 / 0.40 / 0.80 | 20% of input | Tiered by request input: ≤32K, ≤256K, >256K |
| deepseek-v4-pro-0813 | 1.32 | 3.96 | 10% | Peak price. Off-peak is half: 0.66 / 1.98 |
| deepseek-v4.1-flash | 0.30 | 1.20 | 0.006 fixed | Peak price. Off-peak 0.15 / 0.60 / 0.003 |
| qwen4-max | 1.5 | 4.5 | **unverified**, 20% used as a placeholder | Real rate only in the console |
| kimi-k2.7-code | 0.95 | 4.0 | 20% | |

- **Cache writes:** implicit caching has no write premium (E0), so `cacheWrite` = `input`.
- **Peak pricing:** Pi has no time-of-day pricing, so DeepSeek is priced at peak (08:00–22:00 UTC+8). Off-peak runs are overstated by up to 2× in Pi's `cost.total`.
