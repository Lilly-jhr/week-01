/**
 * The policy step. Pure: no Pi, no I/O. Order (DESIGN.md §1):
 *   R-OFF → step-up rules (R-EFFORT-FIRST first) → engine advice (R-ENGINE-CONFIDENCE)
 *   → gates: R-CEIL, R-NOSWITCH-STREAK, R-NOSWITCH-WARM, R-STEPDOWN, R-LATENCY
 *   → floors last: R-FLOOR-SENSITIVE (and a sub-task's inherited floor, R-SUBTASK).
 * Every return names the rule that decided it. "STAY" means no rule wanted a change.
 */
import type { Effort, Policy } from "./policy.ts";
import type { Advice, Features } from "./engines/types.ts";
import type { SwitchEstimate } from "./estimator.ts";

export interface DecideInput {
  policy: Policy;
  off: boolean;
  tier: number;
  effort: Effort;
  features: Features;
  advice: Advice;
  floorTier: number;          // -1 if no floor applies
  estimate: (to: number) => SwitchEstimate; // priced from the current tier to `to`
}

export interface Decision {
  tier: number;
  effort: Effort;
  rule: string;
  reason: string;             // plain words, shown by /route
  candidate_tier: number;     // what the rules and engine wanted before gates and floors
  fired_stepup: string | null;
  blocked_by: string | null;  // a gate that stopped a wanted change
  estimate: SwitchEstimate;
}

export function stepupRule(p: Policy, f: Features): string | null {
  if (f.test_fail_streak >= p.stepup_testfail) return "R-STEPUP-TESTFAIL";
  if (f.cmd_failures >= p.stepup_cmdfail) return "R-STEPUP-CMDFAIL";
  if (f.max_region_edits >= p.stepup_reedit) return "R-STEPUP-REEDIT";
  if (f.calls_since_progress >= p.stepup_stall) return "R-STEPUP-STALL";
  return null;
}

const SIGNAL_WORDS: Record<string, string> = {
  "R-STEPUP-TESTFAIL": "test runs failed in a row",
  "R-STEPUP-CMDFAIL": "several shell commands failed",
  "R-STEPUP-REEDIT": "the same code region was edited repeatedly",
  "R-STEPUP-STALL": "many calls without progress",
};

export function decide(inp: DecideInput): Decision {
  const { policy: p, features: f, advice } = inp;
  const cur = inp.tier;
  const top = p.tiers.length - 1;
  const name = (t: number) => p.tiers[t].name;

  if (inp.off) {
    return { tier: p.off_tier, effort: p.off_effort, rule: "R-OFF", reason: "routing is off: pinned model",
      candidate_tier: p.off_tier, fired_stepup: null, blocked_by: null, estimate: inp.estimate(p.off_tier) };
  }

  let want = cur;
  let effort = inp.effort;
  let rule = "STAY";
  let reason = `stay on ${name(cur)}: no rule wants a change (${advice.engine}: ${advice.rationale})`;
  let blocked: string | null = null;

  // 1. Step-up rules from the policy itself.
  const fired = stepupRule(p, f);
  if (fired) {
    const ei = p.efforts.indexOf(effort);
    if (fired === "R-STEPUP-TESTFAIL" && p.effort_first && ei >= 0 && ei < p.efforts.length - 1) {
      effort = p.efforts[ei + 1];
      rule = "R-EFFORT-FIRST";
      reason = `${f.test_fail_streak} ${SIGNAL_WORDS[fired]}: raised thinking to ${effort} on ${name(cur)} (keeps the cache)`;
    } else if (cur < top) {
      want = cur + 1;
      rule = fired;
      reason = `${SIGNAL_WORDS[fired]}: step up to ${name(want)}`;
    }
  }

  // 2. Engine advice, if confident enough. One change per decision: if R-EFFORT-FIRST already
  //    raised thinking, the engine cannot also switch the model on this call.
  const effortOnly = rule === "R-EFFORT-FIRST";
  if (effortOnly) {
    // keep the effort change; the model question is asked again at the next decision
  } else if (advice.confidence >= p.min_confidence) {
    if (advice.tier > want) {
      want = advice.tier;
      if (!fired) { rule = "ENGINE"; reason = `${advice.engine} advises ${name(want)} (${advice.rationale})`; }
    } else if (advice.tier < cur && !fired) {
      want = Math.max(0, cur - 1); // one step down at a time
      rule = "R-STEPDOWN";
      reason = `${advice.engine} advises stepping down (${advice.rationale})`;
    }
  } else if (advice.tier !== cur && !fired && !effortOnly) {
    blocked = "R-ENGINE-CONFIDENCE";
    reason = `stay on ${name(cur)}: ${advice.engine} confidence ${advice.confidence.toFixed(2)} below ${p.min_confidence}`;
  }

  // R-LATENCY: slow calls make a step down wanted even when the engine says stay.
  const slow = f.latency_median_s !== null && f.latency_median_s > p.latency_target_s;
  if (slow && !fired && want === cur && cur > 0) {
    want = cur - 1;
    rule = "R-LATENCY";
    reason = `median call took ${f.latency_median_s!.toFixed(1)} s (target ${p.latency_target_s} s): step down wanted`;
  }

  const candidate = want;
  const est = inp.estimate(want);

  // 3. Gates on a model change.
  if (want > cur) {
    if (f.spent_usd >= p.ceil_usd) {
      blocked = "R-CEIL"; want = cur;
      reason = `stay on ${name(cur)}: task already spent $${f.spent_usd.toFixed(3)} of the $${p.ceil_usd} ceiling`;
    } else if (f.calls_since_switch < p.min_calls_between_switches) {
      blocked = "R-NOSWITCH-STREAK"; want = cur;
      reason = `stay on ${name(cur)}: only ${f.calls_since_switch} calls since the last switch (min ${p.min_calls_between_switches})`;
    } else if (!fired && est.premium_usd !== null && est.premium_usd > p.max_switch_premium_usd) {
      blocked = "R-NOSWITCH-WARM"; want = cur;
      reason = `stay on ${name(cur)}: switching would cost $${est.premium_usd.toFixed(4)} extra on the next call (limit $${p.max_switch_premium_usd}) and no step-up rule fired`;
    }
  } else if (want < cur) {
    const green = f.last_test === "pass" || f.calls_since_failure >= p.stepdown_calls_without_failure || slow;
    if (!green) {
      blocked = "R-STEPDOWN"; want = cur;
      reason = `stay on ${name(cur)}: no green evidence yet for a step down`;
    } else if (f.calls_since_switch < p.min_calls_between_switches) {
      blocked = "R-NOSWITCH-STREAK"; want = cur;
      reason = `stay on ${name(cur)}: only ${f.calls_since_switch} calls since the last switch (min ${p.min_calls_between_switches})`;
    } else if (est.payback_calls !== null && est.payback_calls > p.payback_calls) {
      // The tier just below does not pay back in time (e.g. two tiers with the same cache-read
      // price). Try the tiers below it, never under the floor, and take the first that does.
      const slowPayback = est.payback_calls;
      let alt = -1;
      for (let t = want - 1; t >= Math.max(0, inp.floorTier); t--) {
        const e = inp.estimate(t);
        if (e.payback_calls === null || e.payback_calls <= p.payback_calls) { alt = t; break; }
      }
      if (alt >= 0) {
        reason = `${reason}; skips ${name(want)} (pays back after ${slowPayback === Infinity ? "never" : slowPayback.toFixed(1)} calls, limit ${p.payback_calls}) for ${name(alt)}`;
        want = alt;
      } else {
        blocked = "R-NOSWITCH-WARM"; want = cur;
        reason = `stay on ${name(cur)}: a step down pays back after ${slowPayback === Infinity ? "never" : slowPayback.toFixed(1)} calls (limit ${p.payback_calls})`;
      }
    }
  }
  if (blocked && rule !== "R-EFFORT-FIRST") rule = blocked;

  // A model change resets thinking to the start level; an effort-only change keeps the model.
  if (want !== cur) effort = p.start_effort;

  // 4. Floors last. Nothing above can take the tier below them.
  if (inp.floorTier >= 0 && want < inp.floorTier) {
    want = inp.floorTier;
    effort = p.start_effort;
    rule = "R-FLOOR-SENSITIVE";
    reason = `floor: a sensitive path was touched, minimum tier ${name(inp.floorTier)}`;
  }

  return { tier: want, effort, rule, reason, candidate_tier: candidate, fired_stepup: fired, blocked_by: blocked,
    estimate: want === candidate ? est : inp.estimate(want) };
}

/**
 * Classify a provider error message from Pi (stopReason "error").
 * "quota": the free quota is used up (Model Studio 403 insufficient_quota) or the provider says
 * "quota exceeded" (Gemini's free-tier 429s). Pi 1.8.0 does not retry these (its
 * NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN), so waiting cannot help: switch at once.
 */
export type ErrorKind = "rate_limit" | "overload" | "too_large" | "quota" | "other";
export function errorKind(msg: string | null | undefined): ErrorKind {
  const m = String(msg ?? "");
  if (/\b413\b|too large|payload too large|request entity/i.test(m)) return "too_large";
  if (/insufficient_quota|free quota has been exhausted|quota exceeded|exceeded your current quota|usage limit reached|available balance|out of budget/i.test(m)) return "quota";
  if (/\b429\b|rate.?limit|too many requests|quota|throttl/i.test(m)) return "rate_limit";
  if (/\b50[0234]\b|overload|unavailable|internal server error|bad gateway|timeout/i.test(m)) return "overload";
  return "other";
}

/**
 * R-FAILOVER: after `count` errors of one kind in a row on the current tier, which tier to use next.
 * Returns null to keep retrying the same model (Pi backs off by itself). Never below the floor.
 */
export function failoverTier(p: Policy, tier: number, floorTier: number, kind: ErrorKind, count: number): number | null {
  const need = kind === "too_large" ? (p.failover_too_large_at_once ? 1 : p.failover_overload)
    : kind === "quota" ? (p.failover_quota_at_once ? 1 : p.failover_rate_limit)
    : kind === "rate_limit" ? p.failover_rate_limit : kind === "overload" ? p.failover_overload : Infinity;
  if (count < need) return null;
  const top = p.tiers.length - 1;
  if (tier < top) return tier + 1;
  const down = tier - 1;
  return down >= 0 && down >= floorTier ? down : null;
}
