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
