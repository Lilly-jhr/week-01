# E4 — What does Pi's compaction do to the prompt cache?

- **Date:** 2026-12-08
- **Setup:** Pi 1.8.0, `modelstudio/qwen3.7-flash`, the fixture task.
- **Threshold:** `settings.json` in this folder lowers the auto-compaction threshold so compaction fires on a small task. Compaction starts when context exceeds `contextWindow − reserveTokens` = 1,000,000 − 997,500 = **2,500 tokens**, and it keeps the most recent 1,000 tokens.
- **Data:** `probe.jsonl`, plus the `compaction` entries in `sessions/*.jsonl`, which carry the summary call's usage.

| Call | Event | Prompt | Uncached input | Cached | Hit % |
|---|---|---|---|---|---|
| 8 | — | 2,830 | 654 | 2,176 | 76.9 |
| — | **auto-compaction** (`reason: threshold`, `tokensBefore` 3,224); summary call: 661 in / 414 out, **0 cached** | | | | |
| **9** | first call after compaction | 3,182 | **1,902** | **1,280** | **40.2** |
| 10, 11 | compaction again before each call (the threshold is deliberately tiny) | ~3,400 | ~2,100 | 1,280 | ~38 |
| 12 | — | 3,518 | 318 | 3,200 | 91.0 |

## Findings
1. **Compaction is a cache reset for everything after Pi's fixed prefix.** After compaction only 1,280 tokens stayed cached: exactly the system prompt and tools prefix, which never changes. The summary replaces the history, so the next request's message prefix is new and the hit rate fell from 77% to 40%.
2. **The summary call is an extra LLM call, sent uncached (0 cache read), and it does not appear as a `message_end` assistant message.** Its usage is only in the session's `compaction` entry, and in the `session_compact` event's `compactionEntry.usage`. A router or receipt that only sums `message_end` usage **undercounts the cost of compaction.** Here the 4 summary calls cost $0.00044, about as much as all 12 agent calls together.
3. Because the cache is already lost, **the call right after a compaction is a cheap moment to switch models**: the switch premium is only on the 1,280-token fixed prefix.

## Companion run: E4a (`../E4a-compact-midrun-abort/`)
- **What it did:** an extension called `ctx.compact()` from `message_end` in the middle of a run, on a session below `keepRecentTokens` (default 20k).
- **The in-flight agent turn was aborted** (`stopReason: aborted`, "This operation was aborted"). The compaction then failed with "Nothing to compact (session too small)", and the task ended unfinished.
- Pi still exited with code 0. That is documented for JSON mode: "A failed or aborted assistant response appears in the event stream but does not by itself produce a nonzero exit status" (`docs/cli-integration.md`, line 46, Pi 1.8.0).
- **Lesson:** the router must not trigger compaction itself mid-run. It should leave compaction to Pi and react to `session_compact`.
