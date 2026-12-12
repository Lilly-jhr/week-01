# E10: can the two tasks that everyone failed be passed at all?

**Question:** A, B and Best all failed `ytmusicapi-909` and `hermes-webui-330`. Are those tasks passable?

**Run:** 12 Dec 2026, 13:57 to 13:59 UTC. Harbor 0.28.0 with its `oracle` agent, which applies the benchmark's own reference solution and then runs the same tests. No model is called. This is a check of the benchmark, not a fourth configuration.

| Task | Reference solution | Detail |
|---|---|---|
| hermes-webui-330 | **Passes** (reward 1) | The three failures are real failures |
| ytmusicapi-909 | **Fails** (reward 0) | 24 of 25 required tests pass. `test_get_playlist_audiobook[OLAK5uy_ksLY…]` fails with `KeyError: Unable to find 'contents'` |

**Why it fails:** that test asks the live YouTube Music service for one audiobook playlist. The service's answer no longer has the expected content. Nothing in the repository can fix that.

**What follows:**
- B and Best had exactly the reference's result on ytmusicapi-909: 24 passed, and the same test failed. A failed all 25.
- We did not change any score. RESULTS.md counts the task as failed for all three configurations.
- We checked this once. The service may have answered differently when the benchmark was built.
