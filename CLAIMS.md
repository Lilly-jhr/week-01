# Claims

Each claim has a confidence, the file that supports it, and the point where it stops holding. All of them are about **these five tasks, these two models and one attempt each**, unless a claim says otherwise.

- **High:** we measured it directly, and the files show it.
- **Medium:** the evidence points that way, but there is another possible explanation or only a few cases.
- **Low:** one case, or an inference.

## About the results

| # | Claim | Confidence | Evidence | Where it stops holding |
|---|---|---|---|---|
| C1 | On these tasks, routing did not pay. Best passed 2 of 5 and cost $0.88 at list price. A passed 3 for $0.82, and B passed 3 for $0.16 | **High** as a record of these runs | RESULTS.md, `runs/*/index.json` | It is not a claim about other tasks, models or a revised policy |
| C2 | Ember alone (B) cost 80% less than flash-lite alone (A) for the same number of passes | **High** on cost, **low** on equal quality | RESULTS.md | 3 of 5 each cannot show equal quality. A real gap of 20 points or more would fit the same result |
| C3 | Best's one extra failure (pyinfra) shows that routing lowers quality | **We do not claim this** | FAILURES.md, "Failed tasks" | Ember wrote every edit, and one attempt cannot separate routing from chance |
| C4 | Most of Best's cost came from the dearer model: 148 of 377 calls and 89% of the cost | **High** | `results/estimate_check.md` (model mix) | |
| C5 | The step-up rule for "no progress" was set too tight. It fired at call 7 in all five runs, before any edit, and caused 20 of 24 step-ups | **High** that it fired, **medium** that it was harmful | `traces/Best/`, FAILURES.md F1 | We did not run a version with a looser rule |
| C6 | ytmusicapi-909 could not be passed on 12 Dec | **Medium** | `experiments/E10-reference-check/` | One run of the reference solution, against a live service |

## About the router

| # | Claim | Confidence | Evidence | Where it stops holding |
|---|---|---|---|---|
| C7 | A model change takes effect at the next LLM call in Pi 1.8.0 | **High** | `experiments/E3-setmodel-next-call/`; `usage.applied` is true in all 326 counted records that carry it | Other Pi versions |
| C8 | Every switch the policy chooses is priced first, both ways, and the estimate is logged | **High** | The 27 rule-driven switches in `traces/Best/` all have an estimate | The 20 failover switches have none (F5) |
| C9 | Estimates on Ember match reported cost in total (98%). On Gemini they are too low (76% when staying, 53% when switching) | **High** | `results/estimate_check.md` | Single calls are often off by 30 to 40%. Totals hide this |
| C10 | Google's automatic cache sometimes misses a warm prefix; Ember's almost never did | **High** that it happened, **medium** on the rate | `results/estimate_check.md` (cache misses) | One day, one region, free tier |
| C11 | Receipts report measured cost correctly | **High** | Each of the five matches the cost recomputed from the session file to within rounding (`results/prediction_checks.json`, S3) | No compaction or sub-task occurred in those runs |
| C12 | The receipt's "pinned to A" estimate should not be read as a saving. It said $1.52; A's real runs cost $0.82 | **High** | `results/estimate_check.md` | |
| C13 | An engine's advice cannot take a call below a floor, and task text never reaches an engine | **High** in code and unit tests, **not tested** in the held-out runs | `plugin/router/src/decide.ts`, `src/engines/types.ts`, `plugin/router/test/router.test.ts` | No held-out run touched a sensitive path. A change that never names the path is not caught (gap 14) |
| C14 | Both engines run with the same policy file | **High** | Unit test; `experiments/E9-judge-engine/` | It says nothing about the quality of the judge's advice |
| C15 | Sub-task routing works: the child sees only its spec, starts cold, and is billed to the parent | **Medium** | `experiments/E8-subtask/`, one fixture run | The agent never used it in the held-out runs, so we have no evidence that it helps |
| C16 | A compaction is treated as a cache reset | **Medium** | Unit test; `experiments/E4-compaction/` | It never occurred in a held-out run |
| C17 | The key guard keeps a key in the environment, in `.env` or in a file's text out of the session and the model's input | **Medium** | `experiments/E11-key-guard/`; unit test | Added after the held-out runs. A command that encodes a key it found indirectly gets past it (gap 24) |

## Our weakest claim

**C2**, that the cheaper model did as well as the dearer one. It matters most for the memo and rests on one attempt at five tasks. One of those could not be passed by anyone. On the four that could, both passed the same three. A pilot on Copperline's own repositories is the way to test it, and the memo asks for that instead of a full change.
