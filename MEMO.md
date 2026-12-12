# Memo: should Copperline route between models?

**To:** VP of Engineering
**From:** Developer Tooling
**Date:** 12 December 2026

## Recommendation

**Do not turn the router on.** On our five test tasks it cost more than either model used alone and solved fewer tasks. Run a pilot instead: one cheaper model, with no switching, on a sample of our own tickets, compared with the model we use today.

## What we tested

We built a router for Pi and ran it on five real GitHub issues that it had not been tuned on. Each issue is judged by its project's own tests.

| | Dearer model alone | Cheaper model alone | Router |
|---|---|---|---|
| Tasks solved | 3 of 5 | 3 of 5 | **2 of 5** |
| Cost of all five, at list price | $0.82 | $0.16 | **$0.88** |
| Cost per solved task | $0.27 | $0.05 | **$0.44** |

## What routing saved and what it cost

- **It saved nothing overall.** It was cheaper than the dearer model on three tasks and much more expensive on the two hardest.
- **It moved to the dearer model too soon.** It took six steps of ordinary reading as a sign of being stuck. The dearer model ended up with 39% of the calls and 89% of the bill.
- **It went back and forth.** When the dearer model was overloaded, the router left it and then returned a few steps later.
- **It solved one task fewer.** We cannot say whether switching caused that or it was chance.

## How far to trust this

- Five tasks, tried once each, are too few to rank quality. The cost difference is clearer than the difference in tasks solved.
- Both models are small ones that we could use for free. **We did not test the frontier model your engineers use today**, so these figures do not predict your bill.
- One of the five tasks could not be solved on the day, even by its official solution.

## What an engineer would see

If the router is switched on, it reports every decision:
- `/route` explains the latest choices in plain words: which model, which rule, and the cost of staying or switching.
- A receipt at the end of each task shows the models used, the cost and the number of switches. Its estimate of the cost without routing was far too high in our tests, so do not read it as a saving.

## How to turn it off

Type **`/route off`**. Pi goes back to one fixed model at once, and stays there until `/route on`. To start with routing off, set `ROUTER_OFF=1`.

## Next steps

1. **Pilot (your decision):** about 50 of our own closed tickets, three tries each, on the cheaper model alone and on today's model.
2. **Fix the router's rules** for reading, overloads and the cost limit, then test it on new tasks.
3. **Turn routing on only if** it beats the better single model on cost, without solving fewer tasks.
