# Observation experiments

Small, cheap runs of the real systems (Pi 1.8.0 in a container, Alibaba Model Studio in Singapore). They observe the
behaviour the router depends on. The interim scenarios cite them as "observed", and DESIGN.md uses them for the
switch-cost model.

| Id | Question | Headline result |
|---|---|---|
| [E0](E0-cache-probe/) | Do the pool models report cache hits? | Yes, all 5, in `prompt_tokens_details.cached_tokens`. No write premium. Counts are rounded to 128-token blocks. Tokenizers differ by about 16% |
| [E1](E1-warm-switch/) | Cost of switching on a warm session | The first call on the new model is a full miss, about 3× the warm cost on DeepSeek. The old model's cache survives a short excursion |
| [E2](E2-effort-change/) | Does an effort change keep the cache? | Yes on this provider. 0 reasoning tokens reported at `high` (open question) |
| [E3](E3-setmodel-next-call/) | Does `setModel` mid-run apply at the next call? | Yes, at the next provider request in the same run (requirement 9) |
| [E4](E4-compaction/) | What does compaction do to the cache? | Resets everything after Pi's fixed ~1.3k-token prefix. The summary call is uncached and its cost is not in `message_end` |
| [E4a](E4a-compact-midrun-abort/) | Extension-triggered compaction mid-run | Aborts the in-flight turn. Pi still exits 0 |
| [E5](E5-cache-ttl/) | How long does the cache stay warm? | It depends on the model: qwen3.7-flash is warm at 184 s and cold at 214 s; deepseek-v4-pro-0813 is still warm at 905 s. The TTL must be per model |
| [E6](E6-provider-error/) | Provider error seen by a harness | Exit 0, `stopReason: error`, 0 tokens. Must be classed as an infrastructure error |
| [E7](E7-thinking-per-model/) | Does the new model see the old one's thinking? | No. Pi sends thinking blocks back only to the model that wrote them |
| [E8](E8-subtask/) | Does a sub-task run in a fresh context with only a spec? (Meta Ember) | Yes. The child starts cold and its cost is added to the parent receipt |
| [E9](E9-judge-engine/) | Does the second engine work on Meta Ember? | Not at first: its answer was cut off at 120 tokens, so the policy ignored it. Fixed |
| [E10](E10-reference-check/) | Can the two held-out tasks that everyone failed be passed? | hermes-webui-330 yes; ytmusicapi-909 no: one test needs live data that has changed |
| [E11](E11-key-guard/) | Does the key guard keep a planted key from the agent? | Yes, in the shell, in a secret file, in a normal file and in a sub-task |

How to run them:
- **Scripts:** `run_probe.sh` (Pi experiments) and `summarize.py` (per-call table), plus the direct-API scripts inside E0 and E5.
- **Fixture:** `fixture/` is a tiny payments ledger with one rounding bug and failing tests.
- **Probe extension:** `../plugin/probe/index.ts`. It only observes and never modifies a request.
