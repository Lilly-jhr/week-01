# Copperline model router for Pi: design

**Stack:** Pi 1.8.0, Harbor 0.28.0 (adapter `harbor_ext/routed_pi.py`, a subclass of Harbor's `pi` agent), policy 1.1.0 ([POLICY.md](POLICY.md)). Two tiers from two providers: economy `muse-ember-1.1` (Meta) and frontier `gemini-3.5-flash-lite` (Google). Experiments E0–E6 ran on our earlier Alibaba pool: what they show about Pi still holds; cache behaviour was checked again on the held-out runs (§3).

## 1. Engines and their shared interface

```
tool results → Signals → Features (numbers only) → engine.suggest() → decide(): policy rules, priced gates → floors last → pi.setModel
```

Every engine implements `suggest(features) → {tier, effort, confidence, rationale}` (`src/engines/types.ts`). Features are counts and flags, such as failed test runs in a row or calls without progress. No ticket, file or tool text reaches an engine.

- **`rules`** (no LLM; used for Best): a score of 0.5 × failed test runs + 0.3 × failed commands + 0.4 × repeat edits + 0.1 × calls without progress. At 1.2 or more it advises a tier up; at 0.2 or less, with green evidence, a tier down.
- **`llm-judge`**: the economy model answers in JSON from the same numbers. It stands in for Jev, which we have no key for. On any error its confidence is 0 and the policy ignores it.

`ROUTER_ENGINE` swaps them; a unit test checks that the policy file's hash does not change. `decide()` (`src/decide.ts`) fires the step-up rules whatever the engine says, takes advice only at 0.6 confidence or more, runs the gates (cost ceiling, 4 calls between switches, priced switch, step-down evidence) and applies floors **last**, so an engine can raise a tier but never take a call below a floor.

## 2. Levels of routing and what context each receives

| Level | When | Context received | Cost |
|---|---|---|---|
| **Per call** | Before the first call, and at `turn_end`, after the tools ran | Pi's full session. Only the model and thinking level change | A new model reads the prefix uncached |
| **Per sub-task** (`subtask` tool) | When the agent hands off a self-contained piece | **Only a written spec:** goal, files, what is known, constraints, done-when test. A fresh `pi --no-session` process with this plugin, starting at economy or the parent's floor | The spec, about 1.5k tokens of fixed prefix and the child's work, on a cold cache. Added to the parent's receipt with `pi.appendUsage` |

## 3. The switch-cost model

`src/estimator.ts` prices the next call both ways and logs both before the change:

- **stay** = cached tokens × current cache price + new tokens × input price + expected output × output price;
- **switch** = the same on the target, with the target's own cache state.

**Inputs.** Prefix = last prompt + its output + new tool results (characters ÷ 4). Expected output = average of the last 5 calls. A cache is warm if that model was called within the lifetime in the policy (300 s, assumed). Each model keeps its own cache, up to the prefix it last saw. A cache write costs the input price here; `cache_write` carries a premium where one exists (a unit test reproduces the brief's 1.25× example).

**When a switch pays.** Premium = switch − stay; payback = premium ÷ saving per later warm call. A step down must pay back within 3 calls. An engine-only step up may cost at most $0.01 extra. A rule-driven step up buys quality: it is priced and logged, not blocked. With a 30k-token warm prefix, 500 new tokens and 300 output tokens:

| Move | Stay | Switch | Pays back |
|---|---|---|---|
| Down, to a cold Ember | $0.0017 | $0.0022 | Within one call |
| Up, to a cold flash-lite | $0.0002 | $0.0098 | Never in money |

**Against reported usage** ([results/estimate_check.md](results/estimate_check.md)): prompt size is accurate. Costs on Gemini are underestimated, because Google's automatic cache sometimes misses a prefix it saw seconds earlier, and the model assumes it will not.

**Not priced:** R-FAILOVER switches. When a model is failing, staying is not an option, so the record has `estimate: null`.

## 4. What each switch loses

| Switch point | What is lost | Where it shows |
|---|---|---|
| Model change | The target's cache for any prefix it has not seen. Pi also drops the old model's thinking blocks, so the new model sees actions without the reasoning | `estimate.switch.cached_tokens`, then `usage.cacheRead` |
| Change to Gemini | Also the thought signatures on earlier tool calls. Gemini rejects the request without them | `gemini_placeholder_signatures` |
| Effort change | No cache loss on Alibaba (E2); not measured on this pool | `effort_changed` |
| Sub-task start | All parent history except the spec | `subtask_start.spec` |
| Compaction | Older turns become a summary, so every model's cache is reset | `compaction` record |

**The one request rewrite.** Pi owns the context, and the plugin leaves it alone with one exception. After a switch to Gemini, a `before_provider_request` handler puts Google's documented placeholder (`skip_thought_signature_validator`) on tool calls that have no signature. It changes no text, tool or message, and it is the same on every call, so it does not break the cache. Without it, our first switch to Gemini after earlier tool calls failed with HTTP 400. The pacer uses the same event only to wait.

## 5. How compaction is handled

The plugin never triggers, blocks or edits compaction. On `session_compact` it marks every model's cache cold, so the next switch is priced as cheap, and it adds the summary call's usage to the receipt (Pi does not send that call through `message_end`, E4). Pi compacts at `window − 16,384` tokens; with 1M-token windows it did not happen in our held-out runs, so only the unit tests and E4 cover it.

## 6. Does a model change take effect at the next LLM call?

**Yes.** In E3 (`experiments/E3-setmodel-next-call/`) an extension called `pi.setModel()` during a run, after call 4. Request 5 and its answer were already on the new model, and so was the switch back. Every decision record repeats the test: `usage.applied` compares the model that ran with the one decided, and it was true every time. Each Best trial's `session_start` record shows that the plugin was loaded inside Harbor, with its versions.

## 7. What the engineer sees and controls

`/route [N]` explains the last N decisions. A receipt at task end shows the model mix, cost, cache hit rate, switches and an ESTIMATE of the cost pinned to A. `/route off`, `--route-off` or `ROUTER_OFF=1` returns Pi to A's model. A policy file with a missing or misspelt key means no routing, never a guessed value. A separate extension, `guard.ts` (added after the held-out runs), hides provider keys from the agent's shell and blanks them in tool results; it edits results before they enter the session, never a request.

**Changes since the interim:** decisions moved from `message_end` to `turn_end`, so they see the tool results; the "cheap moment" for a step down is computed as payback, not a fixed list; sub-tasks run one at a time. On 12 Dec the pool, quota failover, placeholder and pacer changed (POLICY.md changelog).
