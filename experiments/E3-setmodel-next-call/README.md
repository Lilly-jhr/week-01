# E3 — Does a model change made during an agent run take effect at the next LLM call? (Requirement 9)

**Answer: yes.** In Pi 1.8.0 a `pi.setModel()` call made inside a `message_end` handler, while an agent run is
in progress, applies to the **very next provider request in the same run**.

## How it was tested
- **Data:** this experiment shares its run with E1 (`experiments/E1-warm-switch/`). No separate run was needed.
- **The switch:** the probe extension (`plugin/probe/index.ts`) counts assistant messages in `message_end`. After the 4th, it calls `pi.setModel(modelstudio/deepseek-v4-pro-0813)`, and after the 6th it switches back to `qwen3.7-flash`. The agent was mid-task the whole time: every one of calls 1–10 ended in `toolUse`, so none of these calls was a new user prompt.
- **Evidence from `probe.jsonl`, in order:**
  - `assistant call 4 model=qwen3.7-flash`
  - `model_select to=modelstudio/deepseek-v4-pro-0813 source=set`, followed by `action ok=true`
  - `request 5 model=deepseek-v4-pro-0813`, which is the outgoing payload's `model` field from `before_provider_request`
  - `assistant call 5 model=deepseek-v4-pro-0813`
  - the same pattern for the switch back after call 6, so call 7 is `qwen3.7-flash`
- **Provider-side confirmation:** call 5's reported usage has 0 cached tokens and is priced at DeepSeek rates.

## Consistent with source
`AgentSession.prepareRequest` re-reads `agent.state.model` before every request (`packages/coding-agent/src/core/agent-session.ts`, around lines 875–900, at the `main` branch on 2026-12-08). No doc states this in words.

## Not covered by this test
A model change while a response is still streaming. The change is only read when the next request is prepared.
