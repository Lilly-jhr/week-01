# Copperline agent platform: Sim Hours world and scenarios

These are the files as uploaded to Sim Hours with **Upload package (zip)**. The sealed halves are not
in this repository.

| File | What it is |
|---|---|
| `world.yaml` | World `software/copperline-routed-pi-9d683a` v0.2.1. Composed components (pi-runners, router, model-studio, cost-meter) give the platform; unit components carry the request path (route-requests → router-dispatch → model-studio-api) and the usage path (usage-exporter → usage-events → meter-ingest → spend-ledger). Every component has an owner, and the handbook (`runbooks`) holds the owners, policy, runbook and the provider notes from our experiments. |
| `scenarios/s1-review-floor-9d683a/` | S1 "The cheap reviewer": caused inside the routing plugin |
| `scenarios/s2-subagent-burst-9d683a/` | S2 "The 429 storm": caused by Pi (parallel subagent processes), exposing a plugin assumption |
| `scenarios/s3-meter-v2-9d683a/` | S3 "The budget that burned too fast": caused by the provider (usage record shape) |

Related files:
- **Mechanism sources:** `../SOURCES.md`. Each mechanism is cited by alias, with a quote or the observed values.
- **Our own observations:** `../../experiments/` (E0–E6). Each has a README with the command and the finding, plus the raw logs (`results.jsonl`, `probe.jsonl`, `events.jsonl`, Pi session files).
- **Admission results:** `../ADMISSION.md`.
- **Predictions:** `../../PREDICTIONS.md`.

## Where this world simplifies reality

| Simplification | How real systems differ |
|---|---|
| The platform is drawn twice: composed components (pi-runners, router, model-studio, cost-meter) for the picture, and unit components (route-requests → router-dispatch → model-studio-api; usage-events → meter-ingest → spend-ledger) for the faults | In Sim Hours only unit components carry a fault with a fix check, so each fault sits on a unit that stands in for part of the composed router or meter. In reality there is one router and one meter. |
| `usage-exporter` has no connectors | It stands for the provider's usage export. It exists so S3's record-shape change has a writer. In reality usage arrives inside each API response. |
| Routing policy comes from a `policy-service` that other teams publish to (S1) | Our real plugin reads one local `policy/policy.yaml`, frozen for the held-out runs. S1 asks what happens if the policy ever becomes shared and versioned. |
| One provider, one shared API key, a plan limit of 120 requests a minute (S2) | Model Studio's limits are per account and model, summed over every key, and far higher (for example qwen3.7-flash 15,000 RPM; deepseek-v4-pro-0813 1.2M TPM at Tier 1). They also throttle dynamically when the platform is busy. |
| Parallel subagents ship in a "Pi 1.8.1" release (S2) | In Pi 1.8.0 the parallel subagent tool is an example extension you install. |
| The usage record renames `cached_tokens` (S3) | Invented. Model Studio reports `prompt_tokens_details.cached_tokens` (E0). The real versions of S3's mechanism are the gaps we found: the compaction call missing from `message_end` (E4), and child usage missing from the parent's totals. |
| Cache lifetimes are fixed numbers | They come from one observation per gap (E5) and are best-effort on the provider's side. Real lifetimes vary with load. |
| Dashboards, traces and chat answer instantly and without gaps | Real billing exports lag by hours, and real people answer slowly or not at all. |
| Owners, team sizes and the Copperline names | Fictional. The ownership pattern (Developer Tooling, Platform/SRE, FinOps, Security) mirrors a typical platform organisation. |

## What the scenarios mean for the router we finish this week

See `../../DESIGN.md` §7. In short:
- **S1:** the policy loader fails closed, and a missing floor counts as the highest tier.
- **S2:** sub-task concurrency is capped, and 429s count as infrastructure errors, not task failures.
- **S3:** receipts add compaction and child usage, and a test checks cached tokens against the session files.
