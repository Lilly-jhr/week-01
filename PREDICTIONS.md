# Predictions (frozen at the interim commit)

**The question for each scenario:** will it happen in our own runs this week?

**What counts as "our runs":** every Best-configuration trial on the held-out SWE-rebench ids, run
through Harbor 0.28.0 with Pi 1.8.0 and our router plugin on Alibaba Model Studio (Singapore).
Tuning runs do not count.

**How it is scored:** each scenario gets a test that can be checked against `traces/` and `runs/`.
The final's FAILURES.md marks each test 1 (it happened) or 0, and the Brier score (Brier 1950)
compares those outcomes with the probabilities below.

The plugin features named below are the policy rules in `policy/policy.yaml` (v0.1-draft) and the
design in DESIGN.md. The observations are `experiments/E0`–`E6`.

| Scenario | Probability | Happened if… |
|---|---|---|
| S1 · a policy value read as its default, so a floor or ceiling does not apply | **0.07** | Any Best decision record uses a policy value the loader filled from a default because the key was missing; or a call that touched a file matching `R-FLOOR-SENSITIVE` paths ran below the frontier tier |
| S2 · several plugin instances each think they have the whole request budget, and the provider answers 429 | **0.40** | Any Best trial has an assistant message with `stopReason: "error"` and HTTP 429 in `errorMessage`, while two or more Pi processes (parent plus sub-task children, or concurrent Harbor trials) used the same key in that minute |
| S3 · our cost accounting reads usage wrongly, so receipts or traces misstate cost or cache hits | **0.20** | Any Best receipt reports 0 cached tokens while the provider usage for the same calls reported `cached_tokens > 0`; or a receipt's total cost differs by more than 10% from the cost recomputed from per-call provider usage in that trial's session files (child sub-task and compaction-summary calls included) |

## Reasons

### S1: 0.07, low
- **Our policy file does not change during the held-out runs.** We tag and freeze the policy version before the held-out list arrives (plan F4), so the S1 trigger, a schema change shipped by another team, cannot happen as written.
- **The loader is built to fail closed.** It validates every rule id against a schema at start-up and refuses to start on a missing key. A missing floor counts as the highest tier, never as 0. That rules out the silent-default path, unless the validation has a bug.
- **The floor half is unlikely to be tested at all.** SWE-rebench repositories are open-source Python projects that rarely have `payments/` or `auth/` paths, so `R-FLOOR-SENSITIVE` will seldom fire.
- **Why not lower:** the probability is not near 0 because this is new code, written in two days. One unvalidated optional field, for example a per-model TTL in `R-NOSWITCH-WARM` falling back to `default: 180`, would count under the definition.

### S2: 0.40, highest
- **The mechanism is real in our stack.** The Pi subagent example runs up to 4 children at once, each a separate `pi` process (README line 96, `MAX_CONCURRENCY = 4`). Our `R-SUBTASK` level is built on that example. Each child loads our plugin, and the plugin keeps its state in memory, so there is no shared limiter.
- **Concurrency makes it likelier.** We plan Harbor `-n 2`–`3` concurrent trials on one Model Studio key, so even without sub-tasks several processes share one limit. Model Studio applies it per account and model, summed over every key ("Model Studio rate limits").
- **The definition is easy to meet once a 429 happens.** With 2–3 concurrent Harbor trials, two or more Pi processes share the account in almost every minute, so in practice the test is "any 429 in any Best trial", over roughly a thousand calls.
- **The frontier tier's limit is reachable.** Model Studio publishes deepseek-v4-pro-0813 at 1,200,000 tokens per minute per account at Tier 1, input and output counted ("Model Studio rate limits"). Three trials stepped up to frontier at the same time with 40–50k-token contexts and a call every few seconds come close to that. Its dynamic mode can also answer "Too many requests" when the platform is busy, which we cannot control.
- **What keeps it below 0.5:** in our own experiments (E0–E6, about 86 Pi calls) we saw no 429 at all. Best runs spend most calls on the economy tier, whose published limits (qwen3.7-flash 15,000 RPM, 5,000,000 TPM) are far above what three trials send. And Pi does not hide 429s: E6 shows a provider error surfaces as `stopReason: "error"`, which our infrastructure-error rule catches and reruns. The rerun does not erase the event, though: the definition counts the 429 itself.
- **The largest uncertainty:** how often Best steps up to the frontier tier in several trials at once, and how often dynamic throttling fires. Both are unmeasured, which is why this is 0.40 rather than 0.2 or 0.6.

### S3: 0.20, middle
- **The basic field mapping works.** E0 shows that on Model Studio, Pi's client reads `prompt_tokens_details.cached_tokens` into `usage.cacheRead`, so the S3 cause, a renamed field, will not happen as written.
- **Two other accounting gaps can trip the 10% test.** First, the compaction summary call is not in `message_end` (E4); our receipt adds it from `session_compact`. Second, the subagent example does not add child usage to the parent's totals (README line 178); our plugin plans `pi.appendUsage` for each child. If either hook is missing or misfires in a run, the receipt is off.
- **Why it stays at 0.20:** on a 1M-token window, compaction will rarely fire on SWE-rebench tasks, which keeps the first gap small. The sub-task path is new code, which keeps it from going lower.
- **What we will compare against:** the provider's own usage objects in the Pi session files, which E0/E1 showed match Pi's `cost.total` to the cent on Model Studio.

## Ordering and spread
S2 > S3 > S1. Each reason names the plugin feature that raises or lowers it: `R-SUBTASK` with no
shared limiter for S2; the `appendUsage` and `session_compact` accounting for S3; the fail-closed
loader and frozen policy for S1. These predictions are not edited after the interim commit.
Any change of view goes in FAILURES.md at the final, with its reason.
