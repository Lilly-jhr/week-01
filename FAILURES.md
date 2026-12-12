# Failures

Every failure of the plugin that we saw in our runs, and the score of the predictions we made on 9 Dec.

- **Evidence:** decision records in `traces/Best/<task>.jsonl` (counted attempts) and `runs/Best/<task>/<trial>/agent/router/` (every attempt). `#18` means the record with `call: 18`.
- **The rules were frozen before the first Best run** (tag `heldout-freeze-1.1.0`). We saw failures F1 to F4 while the runs were still going and did not fix them, because that would have been tuning on the held-out tasks. They are the first things to change in the next version.

## Predictions, scored

**Brier score: 0.068** over three predictions (0 is perfect; answering 0.5 every time scores 0.25). Computed by `scripts/brier.py` from `results/prediction_checks.json`, which applies the tests written in PREDICTIONS.md.

| Scenario | Predicted | Happened? | (p − outcome)² |
|---|---|---|---|
| S1 · a policy value read as its default | 0.07 | No | 0.0049 |
| S2 · several instances share one budget, and the provider answers 429 | 0.40 | No | 0.1600 |
| S3 · the receipt misstates cost or cache | 0.20 | No | 0.0400 |

**Why none happened, and how much credit we can take:**

- **S1: partly tested.** The policy loaded without errors in every run. But no Best run touched a payments, auth or similar path, so the floor itself was never tried.
- **S2: our largest miss, and mostly luck of the setup.** We gave it 0.40 because we expected 2 or 3 trials at once and parallel sub-tasks on one key. Three things removed that cause:
  - the laptop's memory allowed one trial at a time;
  - the agent never used a sub-task;
  - the pacer, added on 12 Dec, kept calls under Google's per-minute limit.

  No 429 appears in any Best attempt, counted or not. The pacer works within one process, so several sessions on one key could still cause S2.
- **S3: tested, and it held.** Each receipt matches the cost recomputed from the provider's usage in that run's session file to within rounding. No compaction or sub-task occurred, and those were the two paths we thought might break it.
- **The pool changed after the predictions.** They were written for Alibaba Model Studio. The runs used Meta and Google. We score them as written.

## What went wrong in the plugin

| # | Failure | Scenario in PREDICTIONS.md |
|---|---|---|
| F1 | Normal code reading counts as "no progress", so the router steps up too early | None fits |
| F2 | No cooldown after an overloaded model: the router goes straight back to it | Closest to S2 (a busy provider and no memory of it), but the error was 503, not 429 |
| F3 | Waiting for the free tier counts as a slow model, so the router flips back and forth | None fits |
| F4 | Spending continues above the cost ceiling | Closest to S1 (a limit that does not apply), but the value was read correctly; the rule is too weak |
| F5 | Failover switches are not priced | None fits |
| F6 | Costs on Gemini are estimated too low | Closest to S3 (cache reads that are not what we assumed), but the receipts are right; the forecast is wrong |
| F7 | The second engine gave no usable advice on the new pool | None fits |
| F8 | The receipt's "pinned to A" estimate makes routing look like a saving when it was not | Closest to S3 (a receipt that misleads), but S3's test is about measured cost, which was right |

### F1. Reading counts as "no progress"

- **What happened:** R-STEPUP-STALL fires after 6 calls with no file change and no new test result. In all five counted runs the first step up came at call 7, after 6 reading calls and before any file was changed. This rule caused 20 of the 24 step-ups.
- **Why:** an agent normally reads for longer than 6 calls before its first edit. The threshold was a judgement, tuned on one small task.
- **Cost:** each of these switches re-reads the whole prefix uncached on the dearer model.
- **Next version:** start counting only after the first edit, or raise the limit.

### F2. No cooldown after an overload

- **What happened:** Gemini often answered 503 ("high demand"). After two in a row, R-FAILOVER moves the task to Ember. Nothing records that Gemini was just overloaded, so the stall rule steps up again a few calls later, into the same overload.
- **Evidence:** in copier-2646 the router stepped up 10 times and was thrown back 10 times (for example up at #7, #22, #28, #36; back at #18, #24, #32, #39). In 7 of those 10 visits Gemini answered no call at all. fusesoc-776 shows the same 3 times.
- **Cost:** little money, since failed calls are free, but two failed calls plus Pi's backoff each time.
- **Why we missed it:** we built a 10-minute cooldown for quota errors and did not think of overload as lasting.
- **Next version:** the same cooldown for overload.

### F3. Our own waiting looks like a slow model

- **What happened:** R-LATENCY steps down when the median call takes over 8 s. Pi's timer starts before the pacer, so time spent waiting for Google's per-minute limit counted as model time.
- **Evidence:** in the second ytmusicapi-909 attempt (trial `…__LhLCyXy`, not counted because our network failed), Gemini's median call was 17.9 s as the router saw it and 3.6 s without the waits. Ember's was 4.7 s. From #58 to #197 the router stepped down for latency and up for a stall in turn, about 8 calls per cycle. It also fired in the counted runs: in hermes-webui-330 the router saw a median of 57.5 s at #56 and stepped down, while Gemini's own median in that run was 4.5 s.
- **Cost:** that attempt switched 41 times and had cost $0.65 at list price when the network failed. Most of it was Gemini reading a 45k to 150k-token prompt.
- **Does it matter outside the free tier?** The pacer would not be needed there, so this cause goes away. The stall rule's half of the loop would remain.
- **Next version:** subtract pacer waits from the signal.

### F4. Spending continues above the cost ceiling

- **What happened:** once a task has spent $0.50, R-CEIL blocks further step-ups. It does not move a task off frontier, and R-FAILOVER ignores it.
- **Evidence:** same attempt. The ceiling held from #199, but when Ember was overloaded, failover stepped up at #220 ($0.55 spent) and #240 ($0.64). One of those calls (#225) cost $0.045 alone, because Gemini's cache missed a 148k-token prompt.
- **Next version:** above the ceiling, move to the cheapest allowed tier, and fail over upwards only if there is no other choice.

### F5. Failover switches are not priced

- **What happened:** `estimate` is `null` on every R-FAILOVER record, so requirement 3 ("every switch is priced before it happens") is met only for switches the policy chooses. In the counted runs that is 20 of 47 switches, all of them from frontier to economy.
- **Why:** we treated leaving a failing model as having no alternative. The price of the switch could still have been logged.

### F6. Gemini costs more than the router forecasts

- **What happened:** prompt sizes were right (estimated ÷ reported = 1.00), but Gemini calls cost more than forecast. Staying on Gemini was estimated at 76% of its reported cost, and switching to it at 53%. Ember was right overall (98%). All figures are in `results/estimate_check.md`.
- **Switches to Gemini have a second cause:** the router starts from Ember's token count, and the same history counted as more tokens on Gemini, so the prompt was estimated at 77% of its real size. The two tokenizers, or the added placeholder signatures, could explain it; we did not separate them.
- **Why:** Google's automatic cache is not dependable. In A it missed 16 of 17 calls that followed a prompt under 4,096 tokens. Above that size it sometimes reads only part of the prefix from its cache, and sometimes nothing: 3 of 167 calls in A and 4 of 94 in Best. The model assumes that a warm cache always hits. Ember's did: it missed completely on 2 of 540 such calls with a large prompt, across B and Best.
- **Next version:** price an expected hit rate per model, learned from the traces.

### F7. The second engine gave no usable advice

- **Where:** a local run on our fixture (`experiments/E9-judge-engine`), not a held-out run. Best uses the `rules` engine, so no result is affected.
- **What happened:** Ember uses part of its answer allowance for reasoning, and our 120-token cap left it empty or cut off. The engine reported confidence 0 and the policy ignored it, as designed, so the router behaved as if it had no engine advice. The cut-off call was also missing from the receipt.
- **Fixed after the held-out runs:** the cap is 1,000 tokens, and on the same fixture the engine then advised "stay" with confidence 0.70 to 0.85.

### F8. The receipt suggests a saving that did not exist

- **What happened:** each receipt estimates what the task would have cost pinned to A's model, by pricing Best's own tokens at A's prices. Over the five tasks those estimates add up to **$1.52**. A's real runs cost **$0.82**, and Best cost **$0.88**. An engineer who trusts the receipt sees a 42% saving; in fact Best cost 8% more than A.
- **Why:** a run pinned to A takes a different path. It made 218 calls where Best made 377.
- **The label was honest but not enough.** The receipt says "ESTIMATE … a pinned run would take a different path". It is still the number people will quote.
- **Next version:** show it as an upper limit, or replace it with figures from real pinned runs.

## Failed tasks

Best passed 2 of 5. The three it failed:

| Task | A | B | Best | What went wrong in Best |
|---|---|---|---|---|
| pyinfra-1679 | pass | pass | **fail** | The fix was half done: the timeout reached the channel through the jump host, but not the connection to the jump host itself (`KeyError: 'timeout'` in `test_proxyjump_propagates_connecttimeout`). A and B did both |
| hermes-webui-330 | fail | fail | fail | 3 of the 8 tests failed. Gemini made 10 of the 12 edits. Best's most expensive run, at $0.47 |
| ytmusicapi-909 | fail | fail | fail | 24 of 25 required tests passed. The last one reads live data from YouTube Music, and the benchmark's **own reference solution fails it too** (`experiments/E10-reference-check`). B had the same result. A failed all 25 |

**Did routing cause the pyinfra failure?** We cannot tell.
- Ember made every edit, and Ember alone passed this task in B.
- The router's detour to Gemini (#7 to #11) came before the first edit: two small look-ups, then two overload errors.
- The detour may still have changed what Ember did next, because a model does not see the other model's reasoning after a switch. One attempt per task cannot separate that from chance.

## Failures around the plugin

These were not routing failures. RESULTS.md ("Rerun rule") lists every attempt that is not counted.

- The free quota of our first model pool ran out, and then a 20-requests-a-day limit stopped the first version of A.
- The laptop slept during one A run, and its network failed during four Best attempts.
- In Best's hermes-webui run, a failing test printed its environment, including our Gemini key, into the session. We removed it from `runs/` and will replace the key. We then added a guard that hides keys from the agent's shell and blanks them in tool output (`experiments/E11-key-guard`; its limits are in KNOWN_GAPS.md, gap 24).
- Before the held-out runs, Gemini rejected our first switch with HTTP 400 because earlier tool calls had no thought signature. Pi sends a signature only to the model that wrote it. The router now adds Google's documented placeholder.
