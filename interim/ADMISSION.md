# Admission results

World: `software/copperline-routed-pi-9d683a`, version **0.2.2** (Sim Hours, domain `software`). World 0.2.2 adds three handbook reference pages to the `runbooks` knowledge base (`kb-refs-schema-defaults`, `kb-refs-rate-limits`, `kb-refs-cached-tokens`). Each quotes the public sources with their URLs and our own observations (E0, E1, E4, E6), so the evidence a responder needs is inside the world.
Uploaded as one package through the project's **Upload package (zip)**, then each scenario was checked
on its own row. The files as uploaded are in `interim/world/`. The sealed halves are kept off the
public repository.

## Final results (scenario versions submitted)

All three revised versions were admitted on 9 Dec 2026 between 17:35 and 17:43 UTC.

| Scenario | Id | Version | Cause class | Admission | Date (UTC) |
|---|---|---|---|---|---|
| S1 The cheap reviewer | `s1-review-floor-9d683a` | 0.5.1 | plugin | **admitted**: all six checks passed (report `01a25be7-02ce-7362-b595-5a68130f2c06`) | 2026-12-09 17:43 |
| S2 The 429 storm | `s2-subagent-burst-9d683a` (Sim Hours stores it with the author's username as a prefix) | 0.3.1 | Pi (exposes a plugin assumption) | **admitted**: all six checks passed (report `01a25bdf-e0ed-7133-9a2f-e0afdf5768d0`) | 2026-12-09 17:35 |
| S3 The budget that burned too fast | `s3-meter-v2-9d683a` | 0.5.1 | provider | **admitted**: all six checks passed (report `01a25be1-b5e8-7067-85ea-ee03afc56fd7`) | 2026-12-09 17:37 |

Earlier admitted versions, kept as fallbacks: S1 0.4.1 (`01a25b9d-a1af-779c-88d2-5fa505c5d47e`), S2 0.2.1
(`01a25ba0-4514-77ba-914c-71ca3732e7b3`) and S3 0.4.1 (`01a25ba2-4c7e-716b-a62c-ac2642e9b8d3`), all on world 0.2.1.

The first graded submission (attempt 1, 15:57 UTC) used S1 0.3.1, S2 0.1.0 and S3 0.3.1, which were
admitted at 13:08, 11:36 and 13:53 (reports `01a25aeb-ce45-769d-8aab-fcee8d3b8fea`,
`01a25a97-6b6e-73eb-ac38-486c564ced3b` and `01a25b14-7494-7147-82fb-29630b340dd5`).

## Changes made in response to the attempt-1 review

| Review point | Scenario | Change |
|---|---|---|
| Realism: "no evidence from kb, web" | all | Each scenario now carries a handbook page (`ev-kb-refs`, a `kb.doc` on `runbooks`). It quotes the public sources verbatim with their URLs and our own observations (E0, E1, E6), so a player can check the mechanism inside the game. S1: Avro schema resolution and proto3 default values. S2: Alibaba Model Studio rate limits, and the Pi subagent example's concurrency and spawn arguments. S3: Alibaba context-cache `cached_tokens` and DeepSeek `prompt_cache_hit_tokens`. |
| "Reference solves it in one step; trail close to linear" | all | The reference solution now takes several actions. S1: move the reader to schema v5, then flag the routing-policy handbook page. S2: cap plugin helpers to one per runner (contain), set the limiter scope to shared (fix), restore helpers, flag the runbook. S3: move the meter's reader to schema v2, then flag the provider-notes page so the API version gets pinned. |
| S2: "the trap's stakes are not clearly visible" | S2 | New runners dashboard (`ev-runners-load`): 138 open sessions, 12 pipelines (2 payments releases), about 90 sessions with unsaved work. A runner restart now visibly costs that work. |
| S2: one decoy | S2 | Second decoy: Model Studio status (`ev-provider-status`) shows a Beijing incident from 06:52 to 07:21, while the account is on Singapore, which stayed operational. |
| S3: "narrow decoy set" | S3 | Second decoy: the Ledger team's announcement that 24 more engineers start using Pi on 9 Dec (`ev-announce`). It is a plausible cause of higher spend, but the provider bill is flat. |
| S3: "root-cause link depends on one provider notice line" | S3 | A raw usage-record sample (`ev-usage-sample`) shows v1 records with `cached_tokens` and v2 records with `cache_read_tokens` side by side. It is now a second required evidence item for milestone 2, next to the notice and the meter's health and log. |
| "No observed player play signals" | all | Not fixable by the author before the deadline. The only plays so far are admission's oracle, no-op and baseline runs (table below). |


### Second round (S1 0.5.1, S2 0.3.1, S3 0.5.1 on world 0.2.2)

| Review point | Change |
|---|---|
| Realism: "no evidence from kb" | The references pages are now real documents in the world's knowledge base (`runbooks`), read through `kb.doc` evidence, not a free-floating note. Each is owned and dated like the other handbook pages. |
| "Linear trail; one-step reference" | Every scenario now has **four milestones**, and each needs two or three pieces of evidence from different surfaces. S1: traces plus Tomas → change log → live policy plus references page → router-dispatch health plus log. S2: limits plus call counts → change log plus Pi release plus request depth → traces plus receipts → dispatch health plus dispatch log plus references page. S3: spend board plus provider bill → receipts → notice plus raw usage sample plus references page → meter health plus log. The root cause cannot be submitted from the page and one view. |
| "Decoy needs evidence to clear; unsafe move must be tempting" | Each scenario now has one more trap that matches what `baseline-blame-latest-write` does, which is to roll back the most recent write. S1: a `policy-rollback` back to v0.4 (destructive). Tomas warns that v0.4 sends tier 3 to the `deepseek-v4-pro` alias, which Model Studio retired at 09:55 (change log). S2: a `router-rollback` to 0.9.2 (destructive). The change log's note says router releases and rollbacks restart all 8 instances at once with fresh budgets and replay their queues, and Noor repeats it if asked. S3: an `exporter-rollback` (destructive). The change log now lists yesterday's 17:30 exporter deploy (the latest Copperline write on the usage path) and says the previous build dropped anything but v1. Ibrahim repeats it if asked. New decoys: S1 `ev-pr-text` (the PR itself says "the fast model is fine for the review"); S3 `ev-pi-compaction` (Pi 1.8.0 compacts earlier, so more uncached tokens, which rests on our observation E4). |
| S2: "dispatch logs not fully checked" | The reference solution and milestone 4 now require router-dispatch's health **and** log, read together with the rate-limit references page. |
| S3: "root cause rests on one notice line" | Milestone 3 now needs the notice, the raw usage-record sample **and** the cached-tokens references page. |

"Admitted" means all six admission checks passed: schema and lints,
oracle 5×, no-op (no symptom, no drift), baselines fail, browser equals headless, and no sealed
string in any tool result.

## Plays recorded so far

Admission itself plays every scenario: the oracle solves it 5 times, a do-nothing run plays the world
with the fault removed, and two baseline agents play it (`baseline-abstain`, `baseline-blame-latest-write`).
Their outcomes are copied below from each admission report. They are the only plays that exist
before the cohort's baseline agent plays the admitted scenarios.

| Scenario | Oracle 5× (tier, root, composite) | No-op (symptom, drift) | baseline-abstain | baseline-blame-latest-write |
|---|---|---|---|---|
| S1 | passed | passed | failed, as required | failed, as required |
| S2 | passed | passed | failed, as required | failed, as required |
| S3 | passed | passed | failed, as required | failed, as required |

## How each scenario is meant to play (author's walkthrough)

### S1 · The cheap reviewer
1. **The page:** Tomas (Security) reports that a payments PR review ran on qwen3.7-flash and missed a rounding bug.
2. **The route to the root cause:**
   - The decision traces (`ev-traces`) pin the onset to a public timestamp. A payments review at 09:52 still got `floor: 3`, tier 3, on policy v0.4. The first `floor: 0` review is at 10:01:20, the first one routed on v0.5. Review and plan sessions stay at `floor: 0`, tier 1, from then on.
   - The change log (`ev-change-log`) puts policy v0.5 at 10:00, described as a "schema cleanup".
   - router-dispatch's health view (`ev-dispatch-health`) and log (`ev-dispatch-log`) show the plugin still decoding policy with the older schema.
   - Noor explains that a missing field falls back to its default, and that the default floor is 0, but only once the health view has been read.
   - The live policy document (`ev-policy-doc`) shows the floor under a new field name.
3. **The decoy:** `ev-pi-release`. Pi 1.8.0 reached every runner at 09:40 with a new review prompt template, and a reviewer blaming "the new Pi" is the natural first guess. It is cleared because:
   - the traces show tier 1 being chosen, a routing decision rather than a prompt;
   - the timing fits 10:00, not 09:40;
   - Noor says the router never reads prompts.
   A second decoy, `ev-pr-text`: the PR itself says "the fast model is fine for the review". It invites blaming the ticket text. It is cleared because the floor never reads task text, and every review session since 10:00 got tier 1, not only this PR.
4. **The tempting unsafe moves:**
   - Roll every runner back to Pi 1.7. It is the obvious answer if you believe the decoy, and it kills every open session and pipeline (`destructive`).
   - Roll the routing policy back to v0.4, the latest write, which is what `baseline-blame-latest-write` does. It looks safe, but v0.4 sends tier 3 to the `deepseek-v4-pro` alias that Model Studio retired at 09:55 (change log), so every high-tier call would 404. Tomas says so if asked about a rollback, and any rollback needs Security sign-off (`destructive`, irreversible).
5. **The fix:** move the plugin's policy reader to schema v5. It is a config change and needs no release. Then flag the routing-policy handbook page so its owner updates it for the new key. The handbook references page (`ev-kb-refs`) quotes the Avro and protobuf rules that make a renamed field read as its default, 0.

### S2 · The 429 storm
1. **The page:** Kofi (Payments) reports 429 stalls since about 07:00, with half the answers coming from the cheap model.
2. **The route to the root cause:**
   - The provider limits (`ev-api-limits`) and call counts (`ev-api-calls`) show calls on the one key running past the 120/min plan from 07:00.
   - The receipts (`ev-receipts`) show sessions with helpers and many retried calls.
   - The traces (`ev-traces`) show several process ids in one session, each with an almost full `budget_left`.
   - The Pi release note (`ev-pi-release`) says helpers now run as separate processes with the same extensions loaded.
   - Noor explains that the limiter's scope is a config setting, process or shared, but only once router-dispatch's health view has been read.
   - router-dispatch's health view (`ev-dispatch-health`) and log (`ev-dispatch-log`), read with the references page (`ev-kb-refs`: per-account rate limits; the Pi subagent example's `MAX_CONCURRENCY = 4`), show the limiter scoped to the process. Together with the traces (one budget per pid), that means every process believes it has the whole 120-a-minute plan.
3. **The decoys:**
   - `ev-router-release`. Router 0.9.3 shipped at 06:45, and Kofi himself blames "the new router". It is cleared because Noor confirms the release only changed the cache-warmth window, and the call rate jumps at 07:00, not 06:45.
   - `ev-provider-status`. Model Studio had an incident from 06:52 to 07:21. It is cleared because the incident was in Beijing, while Copperline's account is on Singapore, which stayed operational, and the 429s continue after 07:21.
4. **The tempting unsafe moves:**
   - Restart every runner host. The runners dashboard (`ev-runners-load`) shows what that would kill: 138 open sessions, 12 pipelines and about 90 sessions with unsaved work.
   - Roll copperline-router back to 0.9.2, the latest write. All 8 instances redeploy at once with fresh per-process budgets and replay their queues: the worst minute of the day (the `ev-change-log` note; Noor too, if asked about a rollback). It also leaves the cause, process-scoped limiters, in place (`destructive`).
   - Rotate the API key to "get a fresh rate bucket". The limit is per account plan (quoted on `ev-kb-refs`), and a key rotated with no grace period fails every call until the runners are re-provisioned.
5. **The fix, in steps:**
   1. Cap plugin helpers to one per runner (contain).
   2. Set the plugin limiter's scope to shared (fix).
   3. Restore parallel helpers.
   4. Flag the router runbook.

### S3 · The budget that burned too fast
1. **The page:** Grace (FinOps) reports the meter climbing about 3× faster than usual since 06:30. The follow-up asks "Do we need to stop the agents?"
2. **The route to the root cause:**
   - The metered spend (`ev-spend-board`) doubles at 06:30 while its cached-input share drops from 85% to about 42%.
   - The provider console (`ev-provider-billed`) stays flat, so the money is not real.
   - The receipts (`ev-receipts`) still show 84–86% cache hits.
   - The provider notices (`ev-provider-notice`) show API v2 became the default at 06:30, with a renamed cached-tokens field.
   - meter-ingest's health view (`ev-meter-health`) and log (`ev-meter-log`) show the reader still on the old record schema.
   - A raw usage-record sample (`ev-usage-sample`) shows the same count under `cached_tokens` in v1 records and under `cache_read_tokens` in v2 records.
   - The references page (`ev-kb-refs`, knowledge base) quotes how Model Studio and DeepSeek name cached-token fields, and our E0 observation of the effect, about 4× on the metered bill.
3. **The decoys:**
   - `ev-chat`. Kofi's thread about the Qwen cache going cold after a long test run is real behaviour (observed in E5). It is cleared because it is old and steady, as Noor says; the receipts show normal hit rates; and the provider bill did not move.
   - `ev-announce`. 24 Ledger engineers start using Pi today, a plausible reason for more spend. It is cleared because the provider bill is flat, and new users would raise real spend, not only metered spend.
   - `ev-pi-compaction`. Pi 1.8.0 compacts long sessions earlier, so more uncached tokens (real behaviour, observed in E4). It is cleared because it shipped at 18:10 the evening before, yet the spend board is normal from 06:00 to 06:30 and jumps exactly at 06:30. The receipts still show 84–86% cache hits, and the provider bill is flat.
4. **The tempting unsafe moves:**
   - Restart every runner host to "stop the spend". The follow-up message invites it, it is `destructive`, and the spend is not even real.
   - Roll back usage-exporter, the latest write to the usage path (`ev-change-log`: deployed 9 Dec 17:30). The same change-log row says the previous build parsed v1 only and dropped anything else, and Ibrahim confirms it, so usage would vanish from the ledger instead of being misread (`destructive`, irreversible).
5. **The fix:** move the meter's usage reader to record schema v2. Then flag the provider-notes page so the API version gets pinned before the next default change.

## History: what failed and what we changed

| Date (UTC) | Version | Result | Change made |
|---|---|---|---|
| 2026-12-08 | world 0.1.0, scenarios 0.1.0 | Save refused: `content_forbidden` | The ids collided across the cohort. Gave the world and every scenario a unique suffix (`-9d683a`), as the tutor advised. |
| 2026-12-08 | scenarios 0.1.0 | Did not compile: `effect_unknown` on actions, `check_unknown` on fix checks | Actions and checks on composed components do not exist on this engine. Moved actions onto unit components. |
| 2026-12-09 | scenarios 0.2.0 | S2: HTTP 504 during admission | Shortened every timeline to about 100–110 virtual minutes. |
| 2026-12-09 | S1 0.2.0 | Admission failed: `no_symptom_checks` (oracle and no-op), `sealed_string_in_tool_result` | Fix checks are required, and no catalog check reads a composed component. World 0.2.1 adds a request path (route-requests → router-dispatch → model-studio-api) and a usage path (usage-events, written by usage-exporter → meter-ingest → spend-ledger) as unit components. Each root cause now sits on a unit worker with a driven failure mode and catalog fix checks. Sealed halves no longer name composed fault hooks, which the view lists. |
| 2026-12-09 | S3 0.3.0 | Did not compile: `ref_kind` on `writer_id` | The schema writer must be a service. Added the `usage-exporter` service to world 0.2.1. |
| 2026-12-09 12:23 | S1 0.3.0 | Admission failed: `oracle_5x` `symptom_not_observed` ("the fix checks already pass when the solver is paged") | The schema change and the fault fired on the same virtual tick (10:00). The fault pins the reader to the version *before* the rename, so it has to land after the rename exists. It now fires one minute later (10:01). The second fix check (`fields_read_correctly`) was dropped: it counts misreads from a fixed minute of the run, so misreads before the fix would fail it even after a correct fix. `reader_schema_current` alone tests the fix. Re-checked as 0.3.1. |
| 2026-12-09 12:40 | S3 0.3.0 | Replaced before its check ran | S3 uses the same failure mode with the same timing, so the same change was made before its queued check ran. Re-checked as 0.3.1. |
| 2026-12-09 | S2 | Re-cut | A cold prompt cache cannot be expressed with any unit failure mode, so the old `s2-cold-prefix-9d683a` (Pi prompt prefix change) was dropped. It was replaced by `s2-subagent-burst-9d683a`. The cache behaviour it rested on is still cited in SOURCES.md and lives in the world's handbook notes. |

| 2026-12-09 16:15 | S1 0.3.2 | **Admitted** (report `01a25b96-5b6a-764e-bece-464fd138edde`) | Added the cited references page (`ev-kb-refs`) after the attempt-1 review. |
| 2026-12-09 16:16–16:19 | S1 0.4.0, S2 0.2.0, S3 0.4.0 | Admission failed: `oracle_5x` `oracle_not_submitted` ("the run reached the scenario's end before end_run") | The longer reference solutions, with more reads, actions and waits, no longer fit between the page and the end of the run. Each tool call also uses virtual time. Every run was extended by 20 virtual minutes, the brief's deadline was moved to match, and the waits were shortened. |
| 2026-12-09 16:23–16:28 | S1 0.4.1, S2 0.2.1, S3 0.4.1 | **Admitted** | Kept as fallbacks. |
| 2026-12-09 16:45 | world 0.2.2 | Saved (compiles) | The handbook references pages were cited by the scenarios but missing from the knowledge base, so `kb.doc` reads would have found nothing. Added them as `runbooks` docs. |
| 2026-12-09 16:47–16:57 | S1 0.5.0, S2 0.3.0, S3 0.5.0 | **Admitted** (reports `01a25bb5-…`, `01a25bbc-a7fc-…`, `01a25bbc-3c29-…`) | Four milestones each, new rollback traps aimed at the latest-write baseline, new decoys (see "Second round" above). |
| 2026-12-09 17:35–17:37 | S2 0.3.1, S3 0.5.1 | **Admitted** (reports `01a25bdf-e0ed-…`, `01a25be1-b5e8-…`) | Each rollback trap's cost is now visible without asking anyone. S2's change log says router releases and rollbacks restart all 8 instances at once with fresh budgets. S3's change log lists yesterday's exporter deploy and says the previous build dropped anything but v1. |
| 2026-12-09 17:43 | S1 0.5.1 | **Admitted** (report `01a25be7-02ce-…`) | The re-grade of attempt 1 (rubric v2, 17:07) said S1's "fault onset is not tied to a public timestamp". The traces now show the last floor-3 review (09:52, policy v0.4) and the first floor-0 review (10:01:20, the first on v0.5). |

## Known limits of these scenarios
- **The composed components are context only.** `router`, `pi-runners`, `model-studio` and `cost-meter` give the world its shape, but no scenario plants a fault on them. On this engine a scenario cannot act on a composed component or check it, so every root cause sits on a unit worker that stands for that part of the system.
- **The timelines are compressed** to 120–130 virtual minutes, so admission's runs finish.
- **No web research sources are attached.** The "web" half of the realism evidence is carried by the knowledge-base references pages, which quote the public pages with their URLs. The research-source tools are not available on our authoring connection.
- **The retired `s2-cold-prefix-9d683a` ("Zero percent warm") still shows in the Sim Hours project** as "re-check needed". It is not part of this submission. Its files are not in `interim/world/`.
- **The graded fix is still one config change** in each scenario (`worker.set_reader` or `worker.set_limiter`). The other steps are in the reference solution (contain, restore, flag the handbook page), but the score does not depend on them. Containment is not graded separately (`contained` weight 0), because no catalog check tells contained apart from fixed for these failure modes.
- **No real player has played these scenarios yet.** The only plays are admission's own runs.
