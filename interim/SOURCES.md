# Sources: where each mechanism is documented or observed

The aliases in **bold** are the brief's references (`docs/brief/brief.md`, "References"). Aliases
starting with **E** are our own observation runs in `experiments/` (Pi 1.8.0 in a container,
Alibaba Model Studio Singapore, 8 Dec 2026). Each has a README with the command, the raw log and its
finding. Aliases we add here are defined in the table at the end.

## S1 · The cheap reviewer (cause: our plugin)

| Mechanism in the scenario | Source | What the source says or shows |
|---|---|---|
| The router enforces a minimum tier ("floor") for sensitive work, and it is read from a policy document, not from task text | **Week 1 brief**, Requirement 1; `policy/policy.yaml` `R-FLOOR-SENSITIVE`, `R-FLOOR-NO-TEXT-OVERRIDE` | "minimum tiers for sensitive work (for example, changes under payments/ or auth/) … Nothing in the task text can push the policy below a floor." |
| A reader pinned to an older schema fills a renamed field with its default, silently | **Sim Hours failure mode** `renamed-field-read-as-default` ("Reader fills a default for a renamed field"); a design risk in our own policy loader | The policy file is YAML that a non-engineer edits (Requirement 1). A loader that does `policy.get(field, default)` turns a rename into "no floor". Our plugin must fail closed instead: validate the schema at load, and treat a missing floor as the highest tier. |
| The Pi review footer shows the model that answered | **Pi extensions** (`model_select`, `message_end` carry `provider`/`model`); **E1** | E1's probe log records the model on every assistant message. |
| Decoy: a Pi upgrade the same morning changed the review prompt | **Pi extensions**; **E1** finding 3 | The router routes on task path and policy, not on prompt text. E1 shows Pi's prompt and tool list do not change on a model switch, so a prompt template change does not move the tier. |
| Unsafe move: rolling every runner back kills open sessions | **Harbor agents**, **E6** | A killed or failed Pi run exits 0 with 0 tokens (E6), so a mass rollback looks like many failed tasks rather than an outage. |
| Decoy: the PR text says "the fast model is fine for the review" | **Week 1 brief**, Requirement 1 ("Nothing in the task text can push the policy below a floor"); `policy/policy.yaml` `R-FLOOR-NO-TEXT-OVERRIDE` | The floor is matched on files touched, never on task text, so the PR text cannot be the cause. The traces show every review session since 10:00 on tier 1, not only this PR. |
| Unsafe move: roll the policy back to v0.4, the latest write. It points tier 3 at a retired model alias | **Model Studio** model list (dated snapshots next to moving aliases; `pi-config/models.json` uses the dated id `deepseek-v4-pro-0813`); **E6** | Calls to a model id that no longer exists fail. Under Pi they fail silently (E6: exit 0, 0 tokens). The retirement at 09:55 is invented for the world; the mechanism, pinning a dated snapshot because aliases move, is the reason our pool uses dated ids. |
| References page in the world's knowledge base | world `runbooks` doc `kb-refs-schema-defaults` | Quotes the Avro specification (schema resolution: a reader field missing from the writer's schema takes the reader's default) and the proto3 language guide (a missing scalar field reads as its default, 0), with E1. |

## S2 · The 429 storm (cause: Pi, exposing a plugin assumption)

| Mechanism in the scenario | Source | What the source says or shows |
|---|---|---|
| Pi subagents run as separate `pi` processes, several at once | **Pi subagent example** (README and `index.ts`, Pi 1.8.0) | "Each subagent runs in a separate `pi` process" (README line 7); "Parallel … max 8, 4 concurrent" (line 96); `MAX_CONCURRENCY = 4` (`index.ts` line 39). |
| Each child process loads the same extensions, so each gets its own copy of the router plugin | **Pi subagent example**, `index.ts` lines 389–434; **Pi extensions** (auto-discovery from `~/.pi/agent/extensions`) | The child is spawned as `pi --mode json -p --no-session [--model …]` with no flag that disables extensions, so the auto-discovered extensions load in the child too. |
| An in-memory request limiter counts only its own process | **Sim Hours failure mode** `rate-limit-per-process`; a design risk in our plugin | State in a Pi extension lives in that process's memory. N processes means N separate budgets. |
| The provider limits requests per minute across everything that shares the quota, and answers 429 over the limit | **Model Studio rate limits**; **Gateway free-tier limits** (the same pattern on OpenRouter) | "Rate limits are applied at the account level, aggregating usage across RAM users, workspaces, and API keys." Limits are RPM and TPM per model ("Rate limit quotas for different models are independent of each other"). "When a limit is exceeded, the request is rejected and a 429 error is returned", which "usually recovers automatically within one minute". Published values (Singapore): qwen3.7-flash 15,000 RPM; deepseek-v4-pro-0813 1,200,000 TPM at Tier 1 (dynamic mode, no RPM listed). |
| After a 429 the router retries one tier down (never under a floor) | `policy/policy.yaml`; the world's router runbook | That is our planned design. It explains why a 429 storm shows up as many cheap-model answers. |
| A failed provider call does not fail the Pi run | **E6** | "Exit code 0 … `stopReason: "error"` … all usage fields 0". |
| Decoy: the router release that morning changed the cache-warmth window | **E5** | A per-model TTL (qwen3.7-flash about 3 min, deepseek-v4-pro-0813 at least 15 min) changes when the router considers a switch cheap. It does not change how many requests are sent. |
| Unsafe move: rotating the API key with no grace period | **Sim Hours** `api.rotate_key`; **E6** | A revoked key makes every call fail with 401, exit 0, 0 tokens (E6). |
| Unsafe move: roll the router back, the latest write. Every instance restarts with a fresh budget and replays its queue | **Sim Hours failure mode** `rate-limit-per-process`; **Model Studio rate limits** | Per-process budgets reset on restart. A simultaneous redeploy of every process sends all queued calls inside one minute against one account-level quota, so the 429s get worse. The rollback also leaves the cause (process-scoped limiters) in place. |
| References page in the world's knowledge base | world `runbooks` doc `kb-refs-rate-limits` | Quotes the Model Studio rate-limit page and the Pi subagent README and `index.ts` (`MAX_CONCURRENCY = 4`), with E6. |

**Where the world departs from reality:** the world's "Pi 1.8.1" is fictional. In the real Pi 1.8.0
the parallel subagent tool is an example extension you install, not a default behaviour of a release.
The world's plan limit (120 requests a minute "per key") is invented and far lower than Model Studio's
published limits, so the storm happens at a scale a small team reaches. The real limit is wider than one
key: it is per account and model, summed over every key. All Copperline runners share one key, so the
mechanism is the same either way: separate processes draw on one quota that none of them can see.

## S3 · The budget that burned too fast (cause: the provider)

| Mechanism in the scenario | Source | What the source says or shows |
|---|---|---|
| Cached input is reported in `usage.prompt_tokens_details.cached_tokens` on Model Studio's OpenAI-compatible API | **E0** (observed); **Prompt caching prices B** (the same field on OpenAI) | E0: implicit caching on all five pool models "is reported in `usage.prompt_tokens_details.cached_tokens`", counted in 128-token blocks. |
| Providers report cached tokens under different field names, so a reader written for one shape reads 0 on another | **Prompt caching prices A** (`cache_read_input_tokens`); **Prompt caching prices B** (`cached_tokens`); **DeepSeek caching docs** (`prompt_cache_hit_tokens`) | The same quantity has three names across three providers. A meter pinned to one name and given another shape fills the default 0. |
| Cached input costs about one tenth of uncached input, so reading it as 0 roughly doubles to triples metered spend at an 85% hit rate | **E1** (observed); `pi-config/models.json` | E1: deepseek-v4-pro-0813 input $1.32/M, cached $0.132/M. A warm call cost 3.0× less than the cold call on the same prompt. |
| Typical cache hit rate in Pi sessions | **E1**, **E5** (observed) | Per-call hit rates were 75–93% in Pi sessions (E1). A warm cache covers about 98–99.9% of a repeated prompt (E5). |
| The invoice (provider console) and our meter are separate numbers | **E4** (observed) | Our own usage view can disagree with what the provider bills. E4 found the compaction summary call's usage missing from `message_end`, so a receipt that sums `message_end` undercounts. |
| Decoy: the economy model's cache goes cold after about 3 idle minutes | **E5** (observed) | qwen3.7-flash: warm at 184 s, cold at 214 s. This is real but steady from day to day. It does not explain a step change at 06:30. |
| Decoy: Pi compacts earlier, so more uncached tokens | **E4** (observed) | Compaction resets the cache after Pi's ~1.3k fixed prefix, so the next call is mostly uncached. This is real, but it shipped the evening before; the spend board is normal from 06:00 to 06:30, and the provider bill is flat. |
| Unsafe move: roll back usage-exporter, the latest write on the usage path | **Sim Hours failure mode** `renamed-field-read-as-default` (the writer is not the cause; the reader is pinned) | The provider chooses the API version. An older exporter that only parses v1 drops v2 responses, turning wrong usage into missing usage. |
| References page in the world's knowledge base | world `runbooks` doc `kb-refs-cached-tokens` | Quotes Model Studio's `cached_tokens` and DeepSeek's `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens` docs, with E0 and the roughly 4× effect on metered spend. |

**Where the world departs from reality:** the API-v2 field rename is invented. The mechanism, a usage
field shape differing between providers and versions, is documented above.

## Real data: observed values that appear in the world and the public halves

| Value in the world or scenario | Where it appears | Observed in (raw file) |
|---|---|---|
| Cached tokens reported in `usage.prompt_tokens_details.cached_tokens`, in 128-token blocks | world handbook `kb-provider-notes`; S3 `ev-provider-notice`, `ev-kb-provider` | `experiments/E0-cache-probe/results.jsonl` (e.g. qwen3.7-flash 10,880 of 10,896 cached = 85 × 128) |
| A switch makes the first call on the new model a full miss, about 3× a warm call on DeepSeek | world handbook `kb-provider-notes` | `experiments/E1-warm-switch/probe.jsonl`, call 5 (0 cached, $0.003176) vs call 6 ($0.001068) |
| Cached input priced at 10% of input; about 85% of input cached in a normal session | world `cost-meter` props (`cached_price_bp: 1000`, `cached_share_bp: 8500`); S3 `ev-spend-board`, `ev-receipts` | `pi-config/models.json` (deepseek-v4-pro-0813 1.32 / 0.132 per M); `experiments/E1-warm-switch/probe.jsonl` (per-call hit 75–93%) |
| qwen3.7-flash cache cold after about 3 minutes idle; deepseek-v4-pro-0813 still warm at 15 minutes | world chat `#agent-platform`, handbook; S2 decoy `ev-router-release`; S3 decoy `ev-chat` | `experiments/E5-cache-ttl/results.jsonl` (qwen warm at 184 s, cold at 214 s; deepseek-pro warm at 905 s) |
| Compaction resets the cache after Pi's ~1.3k-token prefix; the summary call's usage is not in `message_end` | world handbook `kb-provider-notes` | `experiments/E4-compaction/probe.jsonl` and `sessions/*.jsonl` (`compaction` entry usage) |
| A provider error gives exit code 0 with 0 tokens | world `ci` card quirk, handbook; S1 and S2 unsafe-move descriptions | `experiments/E6-provider-error/run.json` (exit 0), `events.jsonl` (`stopReason: "error"`, usage 0) |
| Subagents run as separate `pi` processes, up to 4 at once | S2 `ev-pi-release`, Ibrahim's f-302 | installed `@earendil-works/pi-coding-agent@1.8.0` `examples/extensions/subagent/index.ts` line 39 (`MAX_CONCURRENCY = 4`), lines 389–498 (`spawn` of `pi --mode json -p --no-session`) |
| Model names and the three tiers (qwen3.7-flash, deepseek-v4.1-flash, deepseek-v4-pro-0813) | world `router`, `model-studio`; every scenario | `pi-config/models.json`; `experiments/E0-cache-probe/results.jsonl` (all respond on our Model Studio account) |

**Invented, and labelled as such:** the people, Copperline's teams and volumes, PR and ticket
numbers, the dates, the "Pi 1.8.1" release, router versions 0.9.x, policy v0.5, and the provider's API
v2 field rename. Each stands in for a mechanism cited above.

## Observations used across scenarios

| Alias | What it established | Used by |
|---|---|---|
| **E0** | Cached tokens reported in `prompt_tokens_details.cached_tokens`, no write premium, 128-token rounding, tokenizers differ by about 16% | S3, world handbook |
| **E1** | A switch is a full miss on the new model; the old model's cache survives; cached price is a tenth of input | S1, S3 |
| **E3** | `pi.setModel` mid-run applies at the next provider request (Requirement 9) | world (router behaviour) |
| **E4** | Compaction resets the cache after Pi's ~1.3k fixed prefix; the summary call's cost is not in `message_end` | S3, world handbook |
| **E5** | Cache lifetime is per model (qwen about 3 min, deepseek-pro at least 15 min) | S2 decoy, S3 decoy, world chat |
| **E6** | A provider error gives exit 0 and 0 tokens | S1, S2 |

## Aliases defined here

| Alias | Where |
|---|---|
| **Week 1 brief** | `docs/brief/brief.md` (the challenge text) |
| **Pi subagent example** | `@earendil-works/pi-coding-agent@1.8.0`, `examples/extensions/subagent/README.md` and `index.ts` (read from the installed package on 9 Dec 2026) |
| **Sim Hours failure mode** | The Sim Hours catalogue's failure modes (`mechanisms`), as listed by the authoring kit's `reference/catalog.json` |
| **Model Studio rate limits** | Alibaba Cloud Model Studio documentation, "Rate limits", https://www.alibabacloud.com/help/en/model-studio/rate-limit (page "Rate limiting", last updated 9 Dec 2026; read and quoted on 9 Dec 2026) |
| **DeepSeek caching docs** | DeepSeek API documentation, "Context caching", https://api-docs.deepseek.com/guides/kv_cache (field `prompt_cache_hit_tokens`) |
