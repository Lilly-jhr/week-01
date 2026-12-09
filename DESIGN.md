# Copperline model router for Pi: design (draft)

**Status at the interim (9 Dec 2026):** this is the design we froze before building. The rules it
enforces are in `policy/policy.yaml` (v0.1-draft). The code is being written for the final. Today the
repository holds only the probe extension (`plugin/probe/`) used for experiments E0–E6. PREDICTIONS.md
cites the features named here. Anything we change while building goes in a changelog at the end of this
file, so the predictions can still be checked against what was planned.

**Stack:** Pi 1.8.0 (`@earendil-works/pi-coding-agent`), Alibaba Model Studio (Singapore,
OpenAI-compatible API), three tiers: economy `qwen3.7-flash`, standard `deepseek-v4.1-flash`,
frontier `deepseek-v4-pro-0813`. Held-out runs go through Harbor 0.28.0.

## 1. How a decision is made

```
signals from the run ─► engine (advice) ─► policy rules ─► floors (applied last) ─► model + effort
                                                │
                                   switch-cost estimate (stay vs switch)
```

1. **Signals.** The plugin watches tool results and edits: failing test commands, failed shell
   commands, the same file region edited again, calls with no progress, files touched, idle time,
   compactions and sub-task starts.
2. **Engine.** It gives advice only, as `suggest(features) → {tier, effort, confidence, rationale}`.
   There are two interchangeable engines: `rules` (no LLM) and `llm-judge` (the economy model, given a
   sanitised feature summary with no task text). The engine is chosen in config, and swapping it changes
   no policy rule.
3. **Policy.** Every rule in `policy/policy.yaml` has an id (`R-…`). Rules can veto or adjust the
   advice: the ceiling, hysteresis (`R-NOSWITCH-STREAK`), warm-cache protection (`R-NOSWITCH-WARM`),
   effort before model (`R-EFFORT-FIRST`), and step-down only at cheap moments (`R-STEPDOWN`).
4. **Floors last.** `R-FLOOR-SENSITIVE` sets the minimum tier from the **files actually touched**.
   Words in the ticket do not set it. `R-FLOOR-NO-TEXT-OVERRIDE` means no text anywhere can lower a
   tier. No engine output and no other rule can go below a floor.
5. **Applying it.** The plugin calls `pi.setModel` and sets the thinking level between calls. E3
   showed a change made in `message_end` applies at the very next provider request in the same run.

## 2. The policy loader fails closed

The loader validates `policy.yaml` against a schema at start-up. It checks that every rule id is
known, that every required key is present, and that every model is one of the tiers.
- On any error the plugin **refuses to start routing**. It logs why and pins the frontier tier (the
  same state as `R-OFF`).
- A missing floor value counts as the **highest** tier, never as 0 or "no floor".
- There are only two deliberate defaults, each logged in the `session_start` trace record:
  - the default tier is `economy`;
  - `R-NOSWITCH-WARM.default` is 180 s, the shortest cache lifetime we observed (E5).

This is the defence against the S1 mechanism: a value read as its default without anyone noticing.

## 3. Switch-cost estimate (`R-NOSWITCH-WARM`)

Before any model change the plugin estimates two numbers, and logs both in the decision record:
- **Stay cost:** the prefix tokens × the current model's cached price, if the cache counts as warm.
- **Switch cost:** the prefix tokens × the new model's full input price. On Model Studio a switch is
  a full miss on the new model (E1), and there is no write premium (E0).

The switch is taken only if the estimated saving pays it back within `payback_calls` (3).
- **When the cache counts as warm:** the time since the last call on that model is below its observed
  lifetime: qwen3.7-flash 180 s, deepseek-v4-pro-0813 900 s (E5).
- **When it counts as cold:**
  - right after a compaction, when only Pi's ~1.3k-token fixed prefix stays cached (E4);
  - at the start of a sub-task;
  - after an idle gap longer than the lifetime.

  These are the "cheap moments" where `R-STEPDOWN` may act.
- **After the call:** the provider's reported usage (`cacheRead`, `cost.total`) is joined to the
  record, so every estimate can be checked against the actual cost.

## 4. Two levels of routing

- **Per call:** a tier and effort for each LLM call. Effort changes come first because on this
  provider they keep the cache (E2).
- **Per sub-task (`R-SUBTASK`):**
  - A sub-task gets a fresh context and its own routing decision from a written spec: the goal, the
    files, what is known so far, the constraints and the acceptance check.
  - It is built on Pi's subagent example (credited), which runs each child as a separate `pi` process,
    with up to 4 at once.
  - **Known risk (S2):** each child process loads its own copy of the plugin, and the plugin's state is
    in memory. Any limiter or budget in the plugin is therefore per process, not shared. The provider's
    limit is per account, summed over every key (Model Studio rate limits). For the final we either
    keep the sub-task concurrency low or move the shared counters to a file that every process reads.

## 5. Cost accounting (receipts)

The receipt adds up the provider's own usage objects, not estimates:
- every `message_end` assistant message;
- **plus** the compaction summary call's usage from `session_compact` (`compactionEntry.usage`).
  It is not a `message_end` message, so a receipt that only sums `message_end` undercounts (E4).
- **plus** each child's usage, folded into the parent with `pi.appendUsage`. The subagent example does
  not add child usage to the parent's totals (its README, line 178).

Cached input is read from Pi's `usage.cacheRead`. On Model Studio, Pi fills it from
`prompt_tokens_details.cached_tokens` (E0). A receipt line "if pinned to frontier" is shown and
labelled as an **estimate**.

## 6. What an engineer sees and controls

- **Decision records:** one JSONL line per decision in `traces/`, with:
  - the signals and the engine's advice;
  - the rule id that decided it;
  - the stay and switch estimates;
  - the tier and effort chosen;
  - then the reported usage joined after the call.

  A `session_start` record gives the plugin, policy and Pi versions. It also proves the plugin
  loaded inside a Harbor trial.
- **`/route`:** the last N decisions in plain words, for example "stepped up to frontier:
  R-STEPUP-TESTFAIL, `pytest tests/test_x.py` failed twice".
- **Receipt at task end:** the model mix, cost split into cached input, uncached input and output, the
  cache hit rate, the number of switches and the pinned estimate.
- **Off switch (`R-OFF`):** `/route off` (or the `--route-off` flag) stops routing and pins the
  frontier tier until `/route on`.

## 7. What the interim scenarios mean for this build

| Scenario | What we build or test because of it |
|---|---|
| S1 The cheap reviewer (a policy value read as its default) | Fail-closed loader (§2); a unit test that a missing floor key refuses to start rather than reading 0 |
| S2 The 429 storm (one quota, many plugin instances) | A cap on sub-task concurrency; a 429 counts as an infrastructure error in the results, never as a failed task; a shared counter if time allows (§4) |
| S3 The budget that burned too fast (cached tokens read as 0) | A receipt test that checks `cacheRead > 0` against the session files; compaction and child usage included (§5) |

## Changelog
- 9 Dec 2026: first draft, frozen with the interim submission.
