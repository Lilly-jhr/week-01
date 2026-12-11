# Interim feedback and what we changed because of it

**Received:** 11 Dec 2026. **Mark:** 88%. Interview: 3 of 5.

The three scenarios stay as they were admitted on 9 Dec:
- world `software/copperline-routed-pi-9d683a@0.2.2`;
- S1 0.5.1, S2 0.3.1, S3 0.5.1.

We did not re-run admission. PREDICTIONS.md is unchanged; it is scored as committed at the interim.

## What the assessment said

| Scenario | Strengths noted | Weaknesses noted |
|---|---|---|
| S2 `s2-subagent-burst` (429 storm) | Plausible, recognisable mechanism. Fair sealed design with milestones, a decoy and tempting destructive actions | Provider details are fictional and cannot be checked against current practice. Public text signposts part of the diagnostic trail. The trail leans heavily on one reference document |
| S1 `s1-review-floor` (policy value read as its default) | Plausible configuration-compatibility incident. Staged public trail. Timing points to a policy publish. Tempting rollback moves | Rests on scenario-specific details nobody has checked. Fairly linear. The decoy may be easy to clear. Narrow diagnostic pair |
| S3 `s3-meter-v2` (cached tokens read as 0) | Plausible provider-schema-to-meter fault. Multi-step, checkable path. A cleared decoy and tempting unsafe moves | Mechanism and magnitude under-specified, and no cited research backs them. Milestones fairly sequential. The exporter-change alternative is thinly ruled out |
| Interview | Named the 429 symptoms. Gave a plausible alternative cause. Explained how Copperline's single request limit differs from production limits | Did not establish the full scope of the highest level |

## What carries into the final

1. **Ground every mechanism in something we observed, not a fictional detail.**
   - The final's claims rest on Model Studio behaviour we measured: cache lifetime per model (E5), effort changes keeping the cache (E2), and a switch being a full miss (E1).
   - Each held-out run adds evidence: provider usage in Pi's session files, and router traces.
   - FAILURES.md cites trace lines, not narrative.
2. **S2 (rate limits).**
   - The world used one simplified request limit.
   - In our real runs, Harbor runs one trial at a time (`-n 1`; each task asks for 8 GB on a 15 GB host), and sub-tasks are capped at one child (`R-SUBTASK.max_concurrent: 1`).
   - FAILURES.md reports whether any 429 appeared, with the trace line, and why or why not.
3. **S1 (silent defaults).**
   - The loader rejects missing, unknown or misspelt keys (`plugin/router/src/policy.ts`).
   - Unit tests cover a missing floor key, a renamed rule and a disabled no-text-override (`plugin/router/test/router.test.ts`).
   - That is the evidence behind S1's low probability, instead of one diagnostic pair.
4. **S3 (accounting).**
   - The magnitude was under-specified.
   - The final measures it: `scripts/compute_results.py` recomputes each Best receipt from per-call provider usage in the session files and reports the difference in per cent.
   - That is the S3 test exactly as PREDICTIONS.md defines it.
5. **Where the interview stopped short: where each scenario stops holding.**
   - KNOWN_GAPS.md lists where our evidence stops: single observations per cache-lifetime gap, one region, one gateway, an unmeasured standard tier.
   - CLAIMS.md gives each claim a confidence bounded by the held-out runs.
