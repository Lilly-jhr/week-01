# E8: a sub-task in a fresh context (level-2 routing)

**Question:** does R-SUBTASK work end to end on the final pool? In the held-out runs the agent never chose to use the `subtask` tool, so this is the trace for it.

**Run:** 12 Dec 2026, Pi 1.8.0, plugin 1.0.0, policy 1.1.0, engine `rules`, on `experiments/fixture`. The prompt told the agent to hand off the diagnosis as a sub-task.

| What | Where | Value |
|---|---|---|
| The child received only a written spec: goal, files, what is known, constraints, done-when | `subtask_start.spec` in `router-…-4.jsonl` | 263 tokens (estimate) |
| It ran as its own process with the same plugin and policy | `router-…-16-sub.jsonl`, `session_start` with `subtask: true` | Rule R-SUBTASK, economy |
| Its cache started cold | First child call | 1,846 prompt tokens, 0 cached |
| Its cost is in the parent's receipt | `receipt.by_source` | main $0.000796 (5 calls), sub-task $0.000810 (4 calls) |

**What it does not show:** that handing work off saves money or helps quality. It is one run on a toy repository, and the prompt asked for the hand-off.
