# Copperline model router for Pi: design

**Stack:**
- Pi 1.8.0 (`@earendil-works/pi-coding-agent`) with one extension, `plugin/router/index.ts`.
- Alibaba Model Studio (Singapore). Three tiers: economy `qwen3.7-flash`, standard `deepseek-v4.1-flash`, frontier `deepseek-v4-pro-0813`.
- Policy `policy/policy.yaml` v1.0.0 ([POLICY.md](POLICY.md)).
- Harbor 0.28.0 with adapter `harbor_ext/routed_pi.py:RoutedPi`, a subclass of Harbor's `pi` agent.

The interim draft of this file (9 Dec) is in git history at tag `interim`. The changelog at the end lists what changed while building.

## 1. Engines and their shared interface

```
tool results ─► Signals ─► Features (numbers only) ─► engine.suggest() ─► decide(): policy rules ─► floors last ─► pi.setModel / setThinkingLevel
                                                        (advice)           gates priced by the estimator
```

**The interface.** Every engine implements `suggest(features) → {tier, effort, confidence, rationale}` (`src/engines/types.ts`).
- `Features` holds only counts and flags: failed test runs in a row, failed commands, edits to one region, calls without progress, spend, latency, calls since the last switch, and cache warmth.
- No ticket text, file content or tool output reaches an engine (R-FLOOR-NO-TEXT-OVERRIDE).

**The two engines:**
- **`rules`** (`src/engines/rules.ts`, no LLM, our best engine). A fixed trouble score: 0.5 × failed test runs + 0.3 × failed commands + 0.4 × repeat edits + 0.1 × calls without progress.
  - At 1.2 or more it advises one tier up.
  - At 0.2 or less, with green evidence, it advises one tier down.
- **`llm-judge`** (`src/engines/llm-judge.ts`). The economy model gets the same Features as JSON and answers in JSON.
  - It stands in for Jev, which we have no key for.
  - It asks again only when the features change.
  - On any error it answers with confidence 0, and the policy ignores it.
  - Its usage is added to the receipt.

**Swapping engines.** The engine is chosen with `ROUTER_ENGINE`. The policy file is the same for both; a unit test checks its hash.

**What advice can and cannot do.**
- `decide()` (`src/decide.ts`, pure and unit-tested) applies the step-up rules whatever the engine says.
- It accepts advice only at ≥0.6 confidence, then runs the gates:
  - R-CEIL, the cost ceiling;
  - R-NOSWITCH-STREAK, the hysteresis;
  - R-NOSWITCH-WARM, the priced switch;
  - R-STEPDOWN, green evidence and payback.
- It applies the floors **last**. An engine can ask for a higher tier but can never take a call below a floor.

## 2. Levels of routing and what context each receives

| Level | When | Context the work receives | Cost |
|---|---|---|---|
| **Per call** | Before the first call (`before_agent_start`) and after every turn whose message asked for tools (`turn_end`, after the tools ran). The decision is made between calls, so no request is ever rewritten | Pi's full, unchanged session: system prompt, tools and history. Only the `model` field and the thinking parameters change | A switch makes the new model read the prefix uncached (E1). An effort change keeps the cache (E2) |
| **Per sub-task** (`subtask` tool, R-SUBTASK) | When the agent hands off a self-contained piece of work | **Only a written spec**, never the parent's history. The spec has the goal, the files, what is known, the constraints and the done-when test. The child is a fresh `pi -p --no-session` process with this plugin. It starts at economy or the parent's floor, whichever is higher | The spec, plus Pi's ~1.5k-token fixed prefix, plus the child's own work, all on a cold cache: a cheap moment to choose a model. The child's usage is folded into the parent with `pi.appendUsage` and the receipt |

## 3. The switch-cost model

For the next call, `src/estimator.ts` prices two options and logs both in the decision record before any change:
- **stay** = cached × the current model's cache price + new tokens × its input price + expected output × its output price;
- **switch** = the same on the target model, with the target's own cache state.

| Term | Where it comes from |
|---|---|
| Prefix size | The last call's prompt (input + cacheRead + cacheWrite) plus its output, plus the new tool results (chars ÷ 4) |
| Warm or cold | Time since that model's last call against the cache lifetime in the policy: 180 s for qwen3.7-flash, 900 s for deepseek-v4-pro (E5). A compaction resets every model to cold |
| How much is cached | The warm part is rounded down to 128-token blocks, as observed (E1). The target's cache counts as warm up to the prefix it last saw: caches are per model and survive a short excursion (E1) |
| Prices | From the policy, including qwen's long-request price tiers. A cache write costs the input price: Model Studio charges no write premium (E0). With another provider, `cache_write` carries the premium, for example 1.25× in the brief's example, which a unit test reproduces |

**When a switch pays:**
- The premium is `switch − stay` for the next call.
- The payback is the premium ÷ the saving per later warm call.
- A step down must pay back within 3 calls. An engine-only step up may cost at most $0.01 extra. A rule-driven step up (failing tests and the like) is a quality decision: it is priced and logged, but not blocked.

**Worked example on our prices.**
- A 30k-token warm prefix on frontier costs $0.0040 to stay.
- Stepping down to economy then costs 30k × $0.03/M = $0.0009, so the switch is cheaper at once (payback 0).
- Stepping **up** from economy costs $0.040 on the switch call against $0.0002 to stay: a $0.04 premium that never pays back in money.
- So on this pool, step-ups are bought for quality, and step-downs are almost always cheap.

**After the call** the provider's reported usage is joined to the same record: `usage.input`, `cacheRead`, `cost`, `cache_hit`. The record also holds `estimate_error_usd` and `applied`, which says whether the model that ran is the one decided.

## 4. What each switch loses

| Switch point | What is lost | Where it shows |
|---|---|---|
| Model change mid-session | The new model's cache for the whole prefix: a full uncached read (E1). Pi drops the old model's thinking blocks from the history (`transform-messages.ts`), so the new model sees the actions but not the reasoning behind them. The system prompt and tools are byte-identical (E1 fingerprints) | Decision record: `switched`, `estimate.switch.cached_tokens`; the next record's `usage.cache_hit` |
| Effort change | Nothing in the cache on Model Studio (E2). On a provider whose cache key includes thinking settings, this would be a reset | `effort_changed`, then `usage.cache_hit` |
| Sub-task start | All of the parent's history, by design: only the spec crosses. Anything the parent knew but did not write in the spec is lost | `subtask_start.spec` in the trace |
| Compaction (Pi's own, left alone) | Older turns are replaced by a summary, so the prefix changes and **every model's cache is reset**. The summary call is billed but is not a `message_end` (E4) | A `compaction` trace record. After it, `coldAll` is set, so the next estimate is cold and any switch is cheap. The summary's usage goes to the receipt |

## 5. How compaction is handled

- The plugin does not trigger, block or rewrite compaction. It has no `context`, `before_provider_request` or `session_before_compact` handler.
- On `session_compact` it marks every model's cache cold, which is exactly when R-STEPDOWN's payback is 0.
- It adds `compactionEntry.usage` to the receipt.
- Compaction triggers at `contextTokens > window − 16384`. With a 1M-token window it should rarely fire on SWE-rebench tasks; the held-out traces show whether it did.

## 6. Does a model change take effect at the next LLM call? Yes, and how we tested it

**E3** (`experiments/E3-setmodel-next-call/`):
- `pi.setModel()` was called from an extension handler during an agent run, after call 4.
- The outgoing payload of request 5 (seen in `before_provider_request`) and assistant message 5 were already on the new model. The same held for the switch back.
- Pi's `prepareRequest` re-reads the model before every request.

**In every trace:** each decision record carries `usage.applied`. That field compares the model the provider reports for the very next call with the model the router chose. RESULTS.md counts any `false`.

**Proof the plugin loaded in Harbor:** each Best trial has `agent/router/router-*.jsonl`. Its `session_start` record holds the plugin version, the policy version and the Pi version.

## 7. What the engineer sees and controls

- `/route [N]`: the last N decisions in plain words, with the stay vs switch estimate.
- A receipt at task end: model mix, cost, cache hit rate, switches, and the pinned-to-A cost labelled ESTIMATE.
- `/route off` / `--route-off` / `ROUTER_OFF=1`: pins configuration A's model.
- JSONL traces, one record per decision.
- A policy file that fails closed: a missing, unknown or misspelt key means no routing and the pinned model.

## Changelog

- **9 Dec (interim):** draft frozen.
- **11 Dec, built:**
  - Decisions moved from `message_end` (E3's hook) to `turn_end`, so a decision sees the tool results of the turn it follows.
  - The "cheap moment" for step-downs is now computed as payback ≤ 3 calls rather than a fixed list.
  - The 128-token cache blocks are modelled.
  - Sub-tasks are our own small tool, built on the subagent example's spawn pattern, with concurrency 1, not 4.
