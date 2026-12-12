# Known gaps

Everything we know is missing, weak or simplified. The router is plugin version 1.0.0 with policy 1.1.0, frozen for A and Best at git tag `heldout-freeze-1.1.0`. A grader should not find a gap that is missing from this list. If you do, it is a mistake on our side, not a choice.

## Evaluation

1. **Five held-out tasks, one attempt each (`-k 1`).**
   - One pass or fail moves a configuration's pass rate by 20 points. No difference in pass rate between A, B and Best on five tasks is statistically meaningful.
   - We report what happened. We do not claim a quality ranking.
2. **Tuning was tiny.**
   - The thresholds were chosen on the old Model Studio pool and not re-tuned for the new one.
   - The policy was tuned on one task (`fabfuel__circuitbreaker-67`), plus a local fixture (`experiments/fixture`).
   - Its thresholds (6 calls without progress, a $0.01 premium limit, an 8 s latency target, and others) are judgement calls, not fitted values.
   - No held-out task was used for tuning. The model pool did change after two aborted attempts on held-out tasks, because the free quotas ran out (gap 21).
3. **"Frontier" is a small model.**
   - A is `gemini-3.5-flash-lite`, Google's small, cheap model. It is the dearer of our two models, but we have no evidence that it is the stronger one.
   - It is A because the stronger Gemini models allow 20 free requests a day and one task needs about 50.
   - So these results do not show what routing saves against a top-end model.
4. **Costs are reference costs, not money spent.**
   - Everything ran on free tiers, so actual spend was $0.
   - Every dollar figure applies list prices read on 12 Dec 2026 to the provider's reported token counts.
   - Ember 1.1 is free only until 15 Dec 2026.
5. **Harbor's own token metrics miss some usage.**
   - Harbor's Pi adapter sums assistant messages and compaction entries. It ignores the `usage` entries our plugin adds with `pi.appendUsage` (sub-task children, judge calls).
   - RESULTS.md therefore computes everything from Pi's session files (`scripts/compute_results.py`), not from Harbor's totals.
6. **The adapter replaces Harbor's `run()`.**
   - `harbor_ext/routed_pi.py` mirrors Harbor 0.28.0's Pi command line. It drops options we do not use: MCP servers, skills, `max_turns`, resume and custom endpoints. Passing them has no effect.
   - It installs Pi from a local bundle, not from npm inside the container.
   - It applies to all three configurations alike, so A and B are "Harbor's Pi agent with our model config", not the untouched built-in adapter.

## Router design

7. **Signals are heuristics.**
   - A "test run" is a shell command that matches a pattern (pytest, unittest, tox, …). Its outcome is the exit code plus a few output patterns. Test runs through other wrappers are not seen.
   - A "region" is a 20-line bucket of an edit's first changed line.
   - Files touched only inside a shell command are found by scanning tokens that look like paths.
8. **Estimates are approximate by design.**
   - The next prompt size is the last prompt + its output + the new tool results (characters ÷ 4), and thinking tokens are counted as characters ÷ 4.
   - Output size is the average of the last 5 calls. Output dominates the error on calls with long answers.
   - A compaction that happens between our decision and the next request is not in that decision's estimate.
9. **Cache lifetimes are assumed.**
   - Neither model's cache lifetime was measured. The policy assumes 300 s for both.
   - If the real lifetime is shorter, "warm" is misjudged and the router underestimates the cost of staying.
10. **Sub-tasks depend on the agent choosing them.**
    - The `subtask` tool exists, is tested (fixture run, `scripts/pi_local.sh`) and is offered to the model.
    - The model decides whether to call it, and in the held-out runs it never did. Level-2 routing is demonstrated only on the fixture (`experiments/E8-subtask`), where the prompt told the agent to use it.
11. **The `llm-judge` engine was not run on the held-out tasks.**
    - It was run on the fixture only: once on the old pool, where it stepped up and exposed a bug (fixed in commit e1724dc), and on the new pool in `experiments/E9-judge-engine`.
    - On the new pool it first gave no usable advice at all (FAILURES.md, F7). We fixed that after the held-out runs, so the plugin differs from tag `heldout-freeze-1.1.0` in `src/engines/llm-judge.ts`, its test, one line of `index.ts` that is display only (`/route` printed `$undefined` for a failover, which has no estimate), and the key guard (gap 24): `guard.ts`, `src/secrets.ts`, one line in `src/subtask.ts` and its loading in `harbor_ext/routed_pi.py`. No routing rule changed.
    - Best uses the `rules` engine, so any claim about the judge's quality would be unsupported, and we make none.
12. **The effort lever is not verified as a quality lever.**
    - E2 showed that changing thinking keeps the cache on Model Studio. We did not repeat it on Meta or Google.
    - It also showed qwen3.7-flash reporting 0 reasoning tokens at `high` on short steps, while later runs report reasoning tokens.
    - We do not know how much raising effort helps.
13. **R-LATENCY was set for other models.**
    - The 8 s median target was chosen on the old pool, and the timing it uses includes the pacer's waits. In practice it measured Google's free-tier limit, not the model (FAILURES.md, F3).
14. **The floor matches only paths the agent touches or names.**
    - A sensitive change made without reading or naming the path (for example, a generated file) would not raise the floor.
    - SWE-rebench repositories have few or no `payments/` or `auth/` paths, so the floor is exercised by unit tests, not by the held-out runs.
15. **`/route` and the receipt in headless runs.**
    - In Harbor's print mode, Pi has no UI. The receipt is written to `receipt-*.txt` and as a `receipt` trace record, not shown on screen.
    - `/route` was exercised in code review and unit-level logic only, not in an interactive session recorded here.
16. **Provider errors.**
    - R-FAILOVER is unit-tested. The quota path was also tested end to end on the fixture, against a model whose free quota really was used up. FAILURES.md says whether it fired in the held-out runs.
    - After a quota error the router adds one short "continue" message to the session, and the pacer does the same for A and B after a per-minute limit. That text is not part of the task.
    - Pi exits 0 on a provider error (E6), so the collector has to recognise infrastructure failures from the session file (RESULTS.md, "Rerun rule").
17. **No live policy reload.**
    - The policy is read once at start-up.
    - A change during a run needs a restart; until then, the old policy stays in force.

18. **The Gemini placeholder signature may cost quality.**
    - After a switch to Gemini, earlier tool calls carry Google's placeholder instead of a real thought signature. Google warns that missing signatures may degrade the model's performance. We did not measure the effect.

19. **Failures seen in the runs and left unfixed.** FAILURES.md F1 to F6 and F8. We did not change the rules after seeing held-out results.
    - Reading counts as no progress.
    - There is no cooldown after overload errors.
    - Pacer waits count as model latency.
    - Spending can continue above the cost ceiling, and a failover ignores the ceiling.
    - Failover switches carry no cost estimate, although requirement 3 asks for one before every switch. The record of the call after a failover is also not joined to its usage.
    - The estimator assumes a warm cache always hits. Gemini's does not.
    - The receipt's "pinned to A" estimate overstated A's real cost by 86% over the five tasks, so it makes routing look like a saving.
20. **The plugin edits one thing in Pi's requests outside sub-tasks.**
    - After a switch to Gemini it adds Google's placeholder signature to earlier tool calls (DESIGN.md §4). Without it Gemini rejects the request. No text, tool or message is changed.

## How the held-out runs were carried out

21. **The setup changed during run day (12 Dec).**
    - Two attempts were abandoned before they gave any result: Best on policy 1.0.0 (one task) and A on `gemini-4-hydrogen` (five tasks). Both ran out of free quota. RESULTS.md lists them.
    - The rerun rule was widened on the same day to cover runs ended by a provider limit or by our own laptop.
22. **The three configurations did not run under identical conditions.**
    - B ran before the pacer existed, at commit `4e3e396`. Ember's limits are far above what B used, so the pacer would not have waited.
    - A and Best share Google's 15 requests and 250K tokens a minute. A spent much of its time waiting, so its **wall-clock times measure the free tier as much as the model**. Compare the latency per call instead: RESULTS.md subtracts the pacer's logged waits from it, because Pi's own call timer includes them.
    - The laptop slept during A's fourth task, and the network failed during four Best attempts. Those tasks were rerun with twice the time limit. No counted run used more than the normal limit.
    - **The rerun rule treats two kinds of outage differently.** A's hermes-webui run ended on Google's own overload errors (503) and counts as a failure. Best's hermes-webui run ended when our network dropped and was rerun. Both follow the rule as written before those runs, but Best got another try and A did not. Best failed again, so no result depends on it.
23. **One held-out task could not be passed on the day.** ytmusicapi-909 needs a test that reads live data from YouTube Music, and the reference solution fails it too (`experiments/E10-reference-check`). In practice the comparison rests on four tasks.

24. **The held-out runs had no protection for the provider keys, and the guard we added later has limits.**
    - Pi runs shell commands in the same container that holds the keys. In Best's hermes-webui run a failing test printed its environment, so one key entered the session and was sent to the model providers with the history.
    - We then added a key guard (`plugin/router/guard.ts`). It was tested on the fixture (`experiments/E11-key-guard`) and on one tuning task through Harbor, not on the held-out tasks.
    - It does not stop a command that reaches a secret by an indirect path and encodes it or sends it out itself. For real use, keys should stay in a proxy outside the container.
    - It recognises secrets by variable name, file name or key format. A secret that matches none of these passes through.

## Interim material

25. **The Sim Hours scenarios simplify the platform.**
    - They describe one gateway, idealised dashboards, deterministic cache lifetimes and fictional owners.
    - The assessment's notes are in `interim/FEEDBACK.md`. We did not re-version the scenarios.
