# Results: A, B and Best on the held-out tasks

**Tasks:** the five ids in [HELDOUT.md](HELDOUT.md), and nothing else. One attempt per task per configuration (`-k 1`).

**When and with what:** Harbor 0.28.0 (`-e podman`) and Pi 1.8.0, run on 12 Dec 2026.
- A and Best ran on git tag `heldout-freeze-1.1.0`.
- B ran on commit `4e3e396`, before the pacer was added.

| Config | What runs |
|---|---|
| **A** | Pi pinned to `google/gemini-3.5-flash-lite` (the dearer model) at Pi's default thinking level, medium. No router |
| **B** | Pi pinned to `meta/muse-ember-1.1` (the cheaper model). No router |
| **Best** | Pi with the router plugin 1.0.0, engine `rules`, policy 1.1.0. Starts on `muse-ember-1.1` and may use `gemini-3.5-flash-lite` |

A and Best also load the pacer (`plugin/router/pacer.ts`), which waits when a model's free per-minute limit is nearly reached.

**How every figure is produced:**
- `python3 scripts/collect_runs.py` copies Harbor's trial output into `runs/<config>/<task>/<trial>/` and Best's decision records into `traces/Best/<task>.jsonl`.
- `python3 scripts/compute_results.py --write` computes the table below from those files.
- No number in the table is typed by hand.

**Costs are reference costs.**
- Both models ran on free tiers, so **actual spend was $0**.
- The costs below are what the same tokens cost at Meta's and Google's list prices, read on 12 Dec 2026.
- They are computed per call from the token counts the provider reported, as Pi recorded them.

<!-- BEGIN GENERATED -->
| Figure | A | B | Best |
|---|---|---|---|
| Tasks passed | 3 / 5 | 3 / 5 | 2 / 5 |
| Total cost, all tasks (list price) | $0.8177 | $0.1619 | $0.8811 |
| Cost per passed task | $0.2726 | $0.0540 | $0.4406 |
| … cached input | $0.0719 | $0.0147 | $0.1094 |
| … uncached input | $0.1173 | $0.0115 | $0.2269 |
| … output | $0.0834 | $0.0277 | $0.1042 |
| Cache hit rate (cached / all input tokens) | 86.0% | 97.8% | 89.9% |
| Median latency per LLM call (pacer waits removed) | 3.3 s | 4.4 s | 3.9 s |
| Wall-clock time per task (median / mean) | 13.4 / 11.9 min | 12.6 / 13.2 min | 17.0 / 17.7 min |
| … of which waiting for the free-tier limit, all tasks | 32.8 min | 0.0 min | 40.0 min |
| Model switches (all tasks) | 0 | 0 | 47 |
| LLM calls (all tasks) | 218 | 343 | 377 |
| Provider errors / attempts | 29 / 7 | 1 / 5 | 51 / 9 |

**Per task**

| Task | A pass | A cost | B pass | B cost | Best pass | Best cost |
|---|---|---|---|---|---|---|
| nesquena__hermes-webui-330_interface | ❌ | $0.2051 | ❌ | $0.0470 | ❌ | $0.4746 |
| pyinfra-dev__pyinfra-1679_interface | ✅ | $0.0914 | ✅ | $0.0178 | ❌ | $0.0290 |
| copier-org__copier-2646 | ✅ | $0.1607 | ✅ | $0.0305 | ✅ | $0.0775 |
| olofk__fusesoc-776_interface | ✅ | $0.1627 | ✅ | $0.0148 | ✅ | $0.0331 |
| sigma67__ytmusicapi-909_interface | ❌ | $0.1978 | ❌ | $0.0519 | ❌ | $0.2669 |
<!-- END GENERATED -->

## Definitions

| Figure | How it is computed |
|---|---|
| Tasks passed | Harbor's verifier reward = 1.0, i.e. the repository's own tests pass |
| Cost per passed task | All cost of the configuration on all five tasks, divided by the tasks it passed. Failed tasks' cost is included |
| Cached input | cacheRead tokens × the model's cached-input price |
| Uncached input | (input + cacheWrite) tokens × its input price |
| Output | Output tokens × its output price |
| Cache hit rate | Cached input tokens ÷ all input tokens |
| Median latency per LLM call | The median, over every successful assistant message, of Pi's `durationMs` minus the time the pacer held that request back. Pi's timer starts before the pacer, and the pacer logs each wait in `agent/pacer/` |
| Waiting for the free-tier limit | The sum of the waits the pacer logged |
| Wall-clock time per task | Harbor's agent execution time: start of the agent's run to its end. Environment setup and the verifier are excluded. For A and Best it includes time the pacer spent waiting |
| Model switches | Changes of model between consecutive assistant messages in a task's main session |

Best's total also includes its sub-task children and judge calls, if any. They are recorded as Pi `usage` entries.

## Rerun rule

Only infrastructure failures are rerun, and the rule is the same for every configuration. Every attempt is listed in `runs/<config>/index.json`.

| Counts as an infrastructure failure | Decided |
|---|---|
| Harbor failed before the agent's first successful call, or every call failed (at the provider or on the network) | 11 Dec, before any run |
| The run ended on a provider quota or rate-limit error | 12 Dec, before any result was counted |
| Our own machine interrupted the run | 12 Dec, **after** it happened to A (below) |

**Attempts not counted:**

| Attempt | What happened |
|---|---|
| Best, policy 1.0.0, copier-2646 | Stopped by us after about 40 calls: the free quota of the old model pool was running out. No result |
| A on `gemini-4-hydrogen`, all five tasks | Each stopped after 1 to 4 calls on a limit of 20 free requests a day. The model was replaced |
| A, ytmusicapi-909 | The laptop slept for 1 h 49 min, 46 minutes into the run, and Harbor's 50-minute limit then ended it. 32 of the 46 minutes were pacer waits, so it might have run out of time anyway |
| A, hermes-webui-330 | Started before the network was back after the sleep. All 4 calls failed to connect |
| Best, ytmusicapi-909 and hermes-webui-330 (first attempts) | The network was down at about 09:55 to 10:00 UTC. All 4 calls of each failed to connect |
| Best, ytmusicapi-909 (second attempt) | The network went down 75 minutes into the run, after 245 calls and $0.65 at list price. It had not finished. This is the most expensive attempt of the week, so we show it here although it does not count |
| Best, hermes-webui-330 (second attempt) | The network dropped from 12:49 UTC, and the run ended at 12:54 on connection timeouts to both providers, after 61 calls and $0.24 at list price. Its unfinished work failed 2 of the 8 tests |

These tasks were rerun with the agent time limit doubled to 100 minutes. No counted run needed more than the normal 50, so the longer limit changed no result. We doubled it because waiting for the free tier counts against it.

## Where Best did worse than A

**Best passed fewer tasks than A or B, and cost more than either.**

- **Passes:** 2 of 5, against 3 of 5 for A and for B. Best failed pyinfra-1679, which A and B both passed. No task was passed by Best alone.
- **Total cost:** $0.88, against $0.82 for A and $0.16 for B. Best cost 8% more than A and 5.4 times as much as B.
- **Cost per passed task:** $0.44, against $0.27 for A and $0.05 for B.
- **By task:** Best cost less than A on the three shorter tasks (copier, fusesoc, pyinfra) and more on the two that everyone failed (hermes-webui, ytmusicapi). Those two make up 84% of Best's cost.
- **Latency per call:** 3.9 s, against 3.3 s for A and 4.4 s for B.
- **Wall-clock time:** the longest median, 17.0 minutes. Do not read this as model speed: A and Best spent 33 and 40 minutes in total waiting for Google's free-tier limit, and B did not wait at all.

**What these results cannot show:** which configuration is better in general. With one attempt on five tasks, a difference of one pass can be chance.

**One task could not be passed on the day.** On ytmusicapi-909, one required test reads live data from YouTube Music, and the benchmark's own reference solution fails it too ([experiments/E10-reference-check](experiments/E10-reference-check/)). We still count the task as failed for all three configurations. B and Best passed the other 24 required tests; A passed none.
