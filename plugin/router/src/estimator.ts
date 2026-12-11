/**
 * Switch-cost estimator (Requirement 3, policy R-NOSWITCH-WARM).
 *
 * For the next LLM call it prices two options from the prefix size, whether each model's cache is
 * still warm (time since that model's last call against its cache lifetime, reset by a compaction)
 * and the tier's prices, including the price of writing uncached input:
 *   stay   = cached part × current cache_read + new part × current cache_write + output × current output
 *   switch = same, on the target model with the target's own cache state
 * The target's cache counts as warm only up to the prefix it last saw (E1: caches are per model and
 * survive a short excursion), so a step back within the lifetime is cheaper than a first switch.
 * Payback: how many later warm calls the cheaper model needs to recover the one-off premium.
 */
import { priceFor, type Policy, type Price } from "./policy.ts";

/** Model Studio caches the previous prefix in 128-token blocks (E1, E5): round the warm part down. */
export const CACHE_BLOCK_TOKENS = 128;

export interface CacheState {
  lastCallMs: number | null; // end of the last call on this tier
  lastPromptTokens: number;  // prompt size (input + cacheRead + cacheWrite) of that call
}

export interface EstimateInput {
  nowMs: number;
  nextPromptTokens: number;  // expected prompt size of the next call
  expectedOutputTokens: number;
  cache: CacheState[];       // one per tier
  coldAll: boolean;          // a compaction since the last call: every cache is reset
  cacheBlockTokens?: number; // cache granularity; default CACHE_BLOCK_TOKENS
  promptForTier?: number[];  // prompt size as each tier would see it (Pi re-sends a model's own
                             // thinking blocks only to that model); defaults to nextPromptTokens
}

export interface CallEstimate {
  tier: number;
  warm: boolean;
  prompt_tokens: number;
  cached_tokens: number;
  uncached_tokens: number;
  usd: number;
}

export interface SwitchEstimate {
  stay: CallEstimate;
  switch: CallEstimate | null;
  premium_usd: number | null;          // switch.usd - stay.usd for the next call
  saving_per_warm_call_usd: number | null; // steady-state saving per later call after switching
  payback_calls: number | null;        // premium / saving; 0 if the switch is cheaper at once; Infinity if never
}

export function isWarm(policy: Policy, tier: number, s: CacheState, nowMs: number, coldAll: boolean): boolean {
  if (coldAll || s.lastCallMs === null || s.lastPromptTokens <= 0) return false;
  return (nowMs - s.lastCallMs) / 1000 < policy.tiers[tier].cache_lifetime_seconds;
}

function blockFloor(n: number, block: number): number { return Math.floor(n / block) * block; }

function cost(p: Price, cached: number, uncached: number, out: number): number {
  return (cached * p.cache_read + uncached * p.cache_write + out * p.output) / 1e6;
}

export function estimateCall(policy: Policy, tier: number, inp: EstimateInput): CallEstimate {
  const s = inp.cache[tier];
  const prompt = inp.promptForTier?.[tier] ?? inp.nextPromptTokens;
  const warm = isWarm(policy, tier, s, inp.nowMs, inp.coldAll);
  const cached = warm ? blockFloor(Math.min(s.lastPromptTokens, prompt), inp.cacheBlockTokens ?? CACHE_BLOCK_TOKENS) : 0;
  const uncached = Math.max(0, prompt - cached);
  const p = priceFor(policy.tiers[tier], prompt);
  return { tier, warm, prompt_tokens: prompt, cached_tokens: cached, uncached_tokens: uncached, usd: cost(p, cached, uncached, inp.expectedOutputTokens) };
}

/** Cost of a later call on a tier once its cache is warm on the whole previous prefix. */
function warmSteadyState(policy: Policy, tier: number, prompt: number, growth: number, out: number): number {
  const p = priceFor(policy.tiers[tier], prompt);
  return cost(p, Math.max(0, prompt - growth), growth, out);
}

export function estimateSwitch(policy: Policy, from: number, to: number | null, inp: EstimateInput, growthPerCall: number): SwitchEstimate {
  const stay = estimateCall(policy, from, inp);
  if (to === null || to === from) return { stay, switch: null, premium_usd: null, saving_per_warm_call_usd: null, payback_calls: null };
  const sw = estimateCall(policy, to, inp);
  const premium = sw.usd - stay.usd;
  const g = Math.max(1, Math.round(growthPerCall));
  const saving = warmSteadyState(policy, from, inp.nextPromptTokens, g, inp.expectedOutputTokens)
    - warmSteadyState(policy, to, inp.nextPromptTokens, g, inp.expectedOutputTokens);
  let payback: number;
  if (premium <= 0) payback = 0;
  else if (saving <= 0) payback = Infinity;
  else payback = premium / saving;
  return { stay, switch: sw, premium_usd: premium, saving_per_warm_call_usd: saving, payback_calls: payback };
}
