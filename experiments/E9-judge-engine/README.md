# E9: the second engine (`llm-judge`) on Meta Ember

**Question:** does the second engine work on the final pool, with the same policy file?

**Runs:** 12 Dec 2026, Pi 1.8.0, policy 1.1.0 (unchanged between the two), `experiments/fixture`, `ROUTER_ENGINE=llm-judge`. One run each, not held-out tasks.

| Run | Judge's advice on calls 2 to 5 | Effect |
|---|---|---|
| `before-fix/` (the code of tag `heldout-freeze-1.1.0`) | Confidence 0 every time: 3 empty answers, 1 cut off in mid-JSON | The policy ignored it (R-ENGINE-CONFIDENCE) and the run finished normally |
| `after-fix/` | "Stay", confidence 0.70 to 0.85, with a reason | Advice accepted; nothing to change |

- **Cause:** Ember spends part of its output allowance on reasoning, even at `reasoning_effort: minimal`. Our cap was 120 tokens; its full answers took 160 to 182.
- **Fix:** the cap is now 1,000. An empty answer is reported as an error. A call with an unusable answer is still billed in the receipt; before the fix, the cut-off one was not.
- **Cost of the advice:** $0.000314 on top of $0.000702 for the task itself (45%), on a 5-call run with a small context.

**What it does not show:** whether the judge's advice is any good. Both runs were easy and never needed a step up.
