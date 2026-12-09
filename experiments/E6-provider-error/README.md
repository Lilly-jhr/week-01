# E6 — What does a provider error look like to Pi and to a harness?

- **Date:** 2026-12-08
- **Setup:** Pi 1.8.0 in JSON mode, with a deliberately invalid `DASHSCOPE_API_KEY`.

## Result (`run.json`, `events.jsonl`, `probe.jsonl`)
- **Exit code 0.**
- One assistant message with `stopReason: "error"`, `errorMessage: "401: {... invalid_api_key ...}"`, and all usage fields 0.
- The run ended `agent_settled {aborted: false}`.
- Nothing was written to stderr.

## Meaning
- **Documented behaviour.** In JSON mode, "a failed or aborted assistant response ... does not by itself produce a nonzero exit status" (`docs/cli-integration.md`, line 46, Pi 1.8.0). Harbor runs Pi as `--print --mode json`.
- **Consequence for Harbor:** a provider failure (bad key, exhausted quota, or Alibaba's `403 AllocationQuota.FreeTierOnly` when Stop-on-Exhaust is on) shows up as a normal trial with 0 tokens and reward 0, which looks like the model failing the task.
- **Rule for our runs:** classify a trial as an **infrastructure error, not a task failure**, when total tokens are 0 or any assistant message has `stopReason: "error"`. Rerun infrastructure errors the same way for every configuration and log each rerun.
