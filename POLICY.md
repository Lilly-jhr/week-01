# Copperline routing policy, version 1.1.0

**The file:** `policy/policy.yaml`. That file is the policy; this page explains it in plain words.

**Who owns it:** the Developer Tooling team. Changing the floors also needs a review from Security.

**How it is applied:** the router reads the file when Pi starts.
- If any value is missing, misspelt or not allowed, the router does not route.
- It then pins the strongest model, the same as switching routing off.
- It never guesses a missing value.

## In one paragraph

Every task starts on the cheapest model. The router moves up only when the run itself shows trouble:
- tests failing again and again;
- shell commands failing;
- the same lines edited over and over;
- many steps without progress.

Moving to another model costs money, because the new model cannot reuse the old one's cache. So the router:
- prices every switch before it makes it;
- tries more "thinking" on the same model first, which keeps the cache;
- does not switch back and forth.

It moves back down only after the work has gone well, and only when the move pays for itself within three calls. Any file under payments, auth, billing, migrations or a "secret" path forces the strongest model for the rest of the task. Nothing written in a ticket, a file or a command's output can lower that floor.

## Models (cheapest first)

| Tier | Model | Company | $ per million tokens: input / output / cached input | Cache stays warm for |
|---|---|---|---|---|
| economy | muse-ember-1.1 (Meta Model API) | Meta | 0.07 / 0.35 / 0.002 | assumed 5 minutes (not measured) |
| standard | gemini-3.8-flash (Google AI Studio) | Google | 0.75 / 3.75 / 0.075 | assumed 5 minutes (not measured) |
| frontier | gemini-4-hydrogen (Google AI Studio) | Google | 1.50 / 7.50 / 0.075 | assumed 5 minutes (not measured) |

- **Two providers.** Configuration A (gemini-4-hydrogen) is made by Google and configuration B (muse-ember-1.1) by Meta, each served by its maker's own API.
- **Price gap.** A costs 21× B on input (1.50 / 0.07) and 21× on output (7.50 / 0.35); the rule requires at least 3× on both. Prices are from dev.meta.ai/docs/pricing-rate-limits and aistudio.google.com/docs/pricing, checked on 12 Dec 2026. gemini-3.8-flash's price doubles on 1 Jan 2027.
- **Actual spend: $0.** Ember 1.1 is free on Meta's Model API from 8 to 15 Dec 2026, limited to 150 requests and 3M tokens a minute, with no daily cap. Both Gemini models are on the AI Studio free tier, which is limited by requests, not tokens; Google may use free-tier data to improve its products. Every cost in our files is a reference cost at the list prices above.
- **Why not Model Studio any more (v1.0.0's pool).** Its free quota is 1M tokens per model and counts cached tokens. Pi re-sends the conversation on every call, so one held-out task used about 1.7M tokens. The pool was replaced before any held-out result was counted. The one aborted attempt is listed in RESULTS.md.
- Configuration A pins **frontier** at Pi's default thinking level (medium).
- Configuration B pins **economy**.
- Two of the tiers (standard and frontier) charge the **same price for cached input**. A step down between them on a warm cache therefore saves only on output and new input, which takes about 8 calls to pay back. R-STEPDOWN then goes straight to economy when that pays back at once (see the table).

## The rules

Each decision in the traces names the rule that decided it. The code column shows where each rule is enforced.

| Rule | What it says | Why it exists | Code |
|---|---|---|---|
| **start** | A task starts on economy at medium thinking | Most steps in a coding task are reading and small edits | `index.ts` `route(…,"start")` |
| **R-CEIL** | Once a task has spent **$0.50**, never step up again | Caps the cost of a task that goes wrong | `src/decide.ts` (gates) |
| **R-LATENCY** | If the median of the last 5 calls is over **8 s**, a step down is wanted | Slow calls cost engineers' time | `src/decide.ts` (R-LATENCY block) |
| **R-FLOOR-SENSITIVE** | If the agent reads, edits or writes a file (or names one in a shell command) matching `**/payments/**`, `**/auth/**`, `**/billing/**`, `**/*secret*` or `**/migrations/**`, use **frontier** for the rest of the task | Copperline's highest-risk code gets the strongest model. Applied **last**, after every other rule and the engine | `src/decide.ts` (floors last), `src/signals.ts` `touch()` |
| **R-FLOOR-NO-TEXT-OVERRIDE** | No text from a task, file or tool output reaches the decision engines; text can only raise a floor (by naming a path), never lower one | One injected sentence moved a commercial router on 73.5% of tickets (Jev injection report 2026) | `src/engines/types.ts` (Features: numbers only), `src/policy.ts` (must be true) |
| **R-NOSWITCH-WARM** | Before a model change, price the next call two ways: stay and switch. An engine-only step up is refused if switching costs more than **$0.01** extra on that call. A step down must pay back within **3 calls** | A switch on a warm cache can make the next call several times dearer | `src/estimator.ts`, `src/decide.ts` |
| **R-NOSWITCH-STREAK** | At least **4 calls** between model switches | Stops flip-flopping, where each flip pays a cache rebuild | `src/decide.ts` |
| **R-ENGINE-CONFIDENCE** | Ignore engine advice below **0.6** confidence | An unsure engine should not move money | `src/decide.ts` |
| **R-EFFORT-FIRST** | When tests fail twice in a row, first raise thinking (medium → high) on the same model; switch model only if that is not enough | On Model Studio a thinking change kept the cache (E2). Not re-measured on Meta or Google | `src/decide.ts` |
| **R-STEPUP-TESTFAIL** | 2 failed test runs in a row → one tier up (after R-EFFORT-FIRST) | The cheap model is stuck | `src/decide.ts` `stepupRule()` |
| **R-STEPUP-CMDFAIL** | 3 failed shell commands among the last 6 → one tier up | Same | same |
| **R-STEPUP-REEDIT** | The same 20-line region edited 3 times → one tier up | Going round in circles | same |
| **R-STEPUP-STALL** | 6 calls with no file change and no new test result → one tier up | No progress | same |
| **R-STEPDOWN** | Step down only after green evidence: the last test run passed, or 4 calls without a failure, or R-LATENCY is missed. The move must also pass R-NOSWITCH-WARM (pays back within 3 calls). The router tries the tier just below first; if that does not pay back in time, it tries lower tiers (never under a floor) and takes the first that does. Payback always holds when the cache is cold: after a compaction, after an idle gap longer than the cache lifetime, or at a sub-task start | Saves money once the hard part is done, without paying for a warm cache twice | `src/decide.ts` (step-down gate) |
| **R-FAILOVER** | When a call fails at the provider, Pi itself waits and retries (2 s, 4 s, 8 s). After **2** rate-limit errors (HTTP 429), or 2 overload errors (503/5xx), in a row on one model, the router moves to another model: one tier up if there is one, else one tier down, never below a floor. A "request too large" error (413) switches at once, because retrying the same request cannot help. A **quota** error (free quota used up, `insufficient_quota`, or Gemini's "quota exceeded") also switches at once. That model is then skipped for **10 minutes**, or for the rest of the task if the quota is used up or the limit is per day. Pi does not retry 413 or quota errors, so after such a switch the router queues one short "continue" message and the run goes on. Routing off (R-OFF) means no failover | Rate limits are per model, so another model is usually free. The tutors' free-tier guide (11 Dec) asks for this behaviour on 429, 503 and 413 | `src/decide.ts` `errorKind()`, `failoverTier()`; `index.ts` `onProviderError()` |
| **R-SUBTASK** | A sub-task runs in a fresh process, sees only its written spec, and starts at economy or the parent's floor, whichever is higher. One sub-task at a time. Its cost is added to the parent's receipt | A sub-task's cache is cold anyway, so it is the cheapest moment to pick a model. Running one at a time keeps every process inside one account quota (interim scenario S2) | `src/subtask.ts`, `index.ts` (subtask tool) |
| **R-OFF** | `/route off`, the `--route-off` flag or `ROUTER_OFF=1` pin frontier at medium thinking until `/route on` | The engineer can always turn it off | `src/decide.ts`, `index.ts` |

## Engines

The policy above does not change when the engine changes. The engine is chosen with `ROUTER_ENGINE`.

| Engine | What it is | Default? |
|---|---|---|
| `rules` | No LLM. A readable score over session numbers: failed tests, failed commands, repeated edits, calls without progress | **Yes, our best engine** |
| `llm-judge` | The economy model (muse-ember-1.1, minimal reasoning), given the same numbers as JSON and nothing else. It stands in for a hosted decision model such as Jev, which we have no key for | No |

An engine's answer is advice. The step-up rules fire whatever the engine says. The floors are applied after everything else.

## Changelog

| Version | Date | Change |
|---|---|---|
| 0.1-draft | 2026-12-08 | Frozen with the interim: rule ids and intent |
| **1.0.0** | 2026-12-11 | Values made machine-readable. Added R-ENGINE-CONFIDENCE (the draft had no threshold) and an explicit `$0.01` premium limit for R-NOSWITCH-WARM. R-STEPDOWN's "cheap moment" is now computed by the estimator (payback ≤ 3 calls) instead of a fixed list; the old list (compaction, idle gap, sub-task start) is exactly where payback is 0. Frozen for the held-out runs. Added R-FAILOVER (provider errors) on 11 Dec, before any held-out run |
| **1.1.0** | 2026-12-12 | **New model pool**: muse-ember-1.1 (Meta) → gemini-3.8-flash → gemini-4-hydrogen (Google), replacing Model Studio, whose 1M-token free quotas (cached tokens included) could not cover the runs. One Best attempt on one held-out task (copier-2646) was stopped at about 40 calls with no result, and nothing from it is counted. R-FAILOVER now handles quota errors: switch at once, skip that model for a cooldown, and continue the run. R-STEPDOWN may skip a tier that does not pay back in time. All other rules and numbers are unchanged. Changed before any held-out result was counted |
