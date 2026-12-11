# E7: Pi re-sends a model's thinking blocks only to that model

- **Date:** 2026-12-11.
- **Setup:** Harbor 0.28.0 smoke trial, configuration Best (router 1.0.0, engine `rules`), Pi 1.8.0, task `swe-rebench/fabfuel__circuitbreaker-67`. Reward 1.0.
- **Files:**
  - `session.jsonl`: Pi's session, with the provider usage on every call;
  - `router-trace.jsonl`: the decision records;
  - `receipt.txt`;
  - `harbor-result.json`.
- **This was a tuning run.** The task is not a held-out id, and this run is not in RESULTS.md.

| Call | Model | Prompt tokens (provider) | What happened |
|---|---|---|---|
| 11 | qwen3.7-flash | 10,497 | qwen has written ~17,100 characters of thinking so far (mostly call 10: 1,988 reasoning tokens) |
| 12 | deepseek-v4.1-flash | **7,248** | Step up (R-STEPUP-REEDIT). The prompt **shrank** by ~3.2k tokens even though new tool output was added: Pi dropped qwen's thinking blocks |
| 25 | deepseek-v4-pro-0813 | 16,398 | |
| 26 | deepseek-v4.1-flash | **14,493** | Step down (R-LATENCY). deepseek-v4-pro's ~10k characters of thinking dropped |
| 29 → 30 | deepseek-v4.1-flash → qwen3.7-flash | 15,045 → **18,412** | Step down (R-STEPDOWN). The prompt **grew** by ~3.4k: qwen's own earlier thinking blocks were sent again |

## Finding

- **What happens.** Pi does not delete another model's thinking. It keeps every thinking block in the session and sends each one only to the model that wrote it (consistent with `transform-messages.ts`).
- **What a switch loses.** The new model sees the old model's actions and tool results, but not its reasoning.
- **What a step back recovers.** A step back to an earlier model gets that model's reasoning back.
- **What this means for prices.**
  - The prompt size, and so the price of a switch, depends on which model is next.
  - A switch away from a model that thought a lot is cheaper than "same prefix, other price" suggests.
  - A step back is dearer than that.
- **What we changed.** The estimator now prices the prompt each model would see (`promptForTier` in `plugin/router/src/estimator.ts`, commit fb55a1b). The interim design did not model this, and Pi's documentation does not mention it.

## Also seen in this run

- **Prior cache from other sessions.** A model switched to for the first time still reported 256 cached tokens (calls 12 and 18). Pi's fixed system prefix was cached from earlier sessions on the same account. This matches E2's finding 3.
- **The provider does not speed up long reasoning.** Frontier calls with long reasoning took 10–36 s (calls 21–25). R-LATENCY's 8 s target then stepped down at call 26.
