/**
 * Policy loader. Reads policy/policy.yaml and validates every key the router uses.
 * It fails closed: on any problem it returns an error and the router pins R-OFF's tier.
 * No value is ever filled from a default (the S1 lesson: a missing key read as its default).
 */
import { readFileSync } from "node:fs";
import { parse } from "yaml";

export type Effort = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
export const ALL_EFFORTS: Effort[] = ["off", "minimal", "low", "medium", "high", "xhigh"];

export interface Price { input: number; output: number; cache_read: number; cache_write: number }
export interface Tier {
  name: string;
  model: string; // provider/id
  price: Price;
  price_above_input_tokens: Array<Price & { above: number }>;
  cache_lifetime_seconds: number;
}

export interface Policy {
  version: string;
  tiers: Tier[];
  start_tier: number; // index into tiers
  start_effort: Effort;
  efforts: Effort[];
  ceil_usd: number;
  latency_target_s: number;
  latency_window: number;
  floor_tier: number;
  floor_paths: string[];
  no_text_override: boolean;
  max_switch_premium_usd: number;
  payback_calls: number;
  min_calls_between_switches: number;
  min_confidence: number;
  effort_first: boolean;
  stepup_testfail: number;
  stepup_cmdfail: number;
  stepup_cmdfail_window: number;
  stepup_reedit: number;
  reedit_region_lines: number;
  stepup_stall: number;
  stepdown_calls_without_failure: number;
  failover_rate_limit: number;
  failover_overload: number;
  failover_too_large_at_once: boolean;
  failover_quota_at_once: boolean;
  quota_cooldown_s: number;
  subtask_max_concurrent: number;
  subtask_inherit_floor: boolean;
  subtask_timeout_s: number;
  off_tier: number;
  off_effort: Effort;
}

export class PolicyError extends Error {}

function req(obj: any, path: string): any {
  let cur = obj;
  for (const k of path.split(".")) {
    if (cur === null || typeof cur !== "object" || !(k in cur)) throw new PolicyError(`missing key: ${path}`);
    cur = cur[k];
  }
  if (cur === null || cur === undefined) throw new PolicyError(`empty key: ${path}`);
  return cur;
}
function num(obj: any, path: string, min = 0): number {
  const v = req(obj, path);
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) throw new PolicyError(`not a number >= ${min}: ${path}`);
  return v;
}
function bool(obj: any, path: string): boolean {
  const v = req(obj, path);
  if (typeof v !== "boolean") throw new PolicyError(`not true/false: ${path}`);
  return v;
}
function str(obj: any, path: string): string {
  const v = req(obj, path);
  if (typeof v !== "string" || !v.trim()) throw new PolicyError(`not text: ${path}`);
  return v;
}
function effort(obj: any, path: string): Effort {
  const v = str(obj, path);
  if (!ALL_EFFORTS.includes(v as Effort)) throw new PolicyError(`unknown effort '${v}': ${path}`);
  return v as Effort;
}
function price(obj: any, path: string): Price {
  return {
    input: num(obj, `${path}.input`), output: num(obj, `${path}.output`),
    cache_read: num(obj, `${path}.cache_read`), cache_write: num(obj, `${path}.cache_write`),
  };
}

const KNOWN_TOP_KEYS = new Set([
  "version", "updated", "owner", "tiers", "start_tier", "start_effort", "efforts",
  "R-CEIL", "R-LATENCY", "R-FLOOR-SENSITIVE", "R-FLOOR-NO-TEXT-OVERRIDE", "R-NOSWITCH-WARM",
  "R-NOSWITCH-STREAK", "R-ENGINE-CONFIDENCE", "R-EFFORT-FIRST", "R-STEPUP-TESTFAIL", "R-STEPUP-CMDFAIL",
  "R-STEPUP-REEDIT", "R-STEPUP-STALL", "R-STEPDOWN", "R-FAILOVER", "R-SUBTASK", "R-OFF",
]);

/** Validate a parsed policy object. Throws PolicyError on the first problem. */
export function validatePolicy(raw: any): Policy {
  if (!raw || typeof raw !== "object") throw new PolicyError("policy is not a mapping");
  for (const k of Object.keys(raw)) if (!KNOWN_TOP_KEYS.has(k)) throw new PolicyError(`unknown key: ${k}`);
  for (const k of KNOWN_TOP_KEYS) if (!(k in raw)) throw new PolicyError(`missing key: ${k}`);

  const tiersRaw = req(raw, "tiers");
  if (!Array.isArray(tiersRaw) || tiersRaw.length < 2) throw new PolicyError("tiers: need at least two");
  const tiers: Tier[] = tiersRaw.map((t: any, i: number) => {
    const model = str(t, "model");
    if (!model.includes("/")) throw new PolicyError(`tiers[${i}].model must be provider/id`);
    const above = (t.price_above_input_tokens ?? []) as any[];
    if (!Array.isArray(above)) throw new PolicyError(`tiers[${i}].price_above_input_tokens must be a list`);
    return {
      name: str(t, "name"), model, price: price(t, "price"),
      price_above_input_tokens: above.map((a, j) => ({ above: num(a, "above", 1), ...price({ p: a }, "p") }))
        .sort((a, b) => a.above - b.above),
      cache_lifetime_seconds: num(t, "cache_lifetime_seconds", 1),
    };
  });
  const tierIndex = (name: string, path: string) => {
    const i = tiers.findIndex((t) => t.name === name);
    if (i < 0) throw new PolicyError(`${path}: unknown tier '${name}'`);
    return i;
  };
  const efforts = req(raw, "efforts");
  if (!Array.isArray(efforts) || efforts.length === 0) throw new PolicyError("efforts: need a list");
  efforts.forEach((_e: any, i: number) => effort(efforts, String(i)));

  const p: Policy = {
    version: str(raw, "version"),
    tiers,
    start_tier: tierIndex(str(raw, "start_tier"), "start_tier"),
    start_effort: effort(raw, "start_effort"),
    efforts: efforts as Effort[],
    ceil_usd: num(raw, "R-CEIL.max_cost_usd_per_task"),
    latency_target_s: num(raw, "R-LATENCY.target_median_seconds_per_call", 0.1),
    latency_window: num(raw, "R-LATENCY.window_calls", 1),
    floor_tier: tierIndex(str(raw, "R-FLOOR-SENSITIVE.minimum_tier"), "R-FLOOR-SENSITIVE.minimum_tier"),
    floor_paths: req(raw, "R-FLOOR-SENSITIVE.paths"),
    no_text_override: bool(raw, "R-FLOOR-NO-TEXT-OVERRIDE.enabled"),
    max_switch_premium_usd: num(raw, "R-NOSWITCH-WARM.max_switch_premium_usd"),
    payback_calls: num(raw, "R-NOSWITCH-WARM.payback_calls", 1),
    min_calls_between_switches: num(raw, "R-NOSWITCH-STREAK.min_calls_between_switches"),
    min_confidence: num(raw, "R-ENGINE-CONFIDENCE.min_confidence"),
    effort_first: bool(raw, "R-EFFORT-FIRST.enabled"),
    stepup_testfail: num(raw, "R-STEPUP-TESTFAIL.failed_test_runs_in_a_row", 1),
    stepup_cmdfail: num(raw, "R-STEPUP-CMDFAIL.failed_commands", 1),
    stepup_cmdfail_window: num(raw, "R-STEPUP-CMDFAIL.within_last_tool_results", 1),
    stepup_reedit: num(raw, "R-STEPUP-REEDIT.edits_to_same_region", 1),
    reedit_region_lines: num(raw, "R-STEPUP-REEDIT.region_lines", 1),
    stepup_stall: num(raw, "R-STEPUP-STALL.calls_without_progress", 1),
    stepdown_calls_without_failure: num(raw, "R-STEPDOWN.calls_without_failure", 1),
    failover_rate_limit: num(raw, "R-FAILOVER.rate_limit_errors_before_switch", 1),
    failover_overload: num(raw, "R-FAILOVER.overload_errors_before_switch", 1),
    failover_too_large_at_once: bool(raw, "R-FAILOVER.too_large_switch_at_once"),
    failover_quota_at_once: bool(raw, "R-FAILOVER.quota_exhausted_switch_at_once"),
    quota_cooldown_s: num(raw, "R-FAILOVER.quota_cooldown_seconds", 1),
    subtask_max_concurrent: num(raw, "R-SUBTASK.max_concurrent", 1),
    subtask_inherit_floor: bool(raw, "R-SUBTASK.inherit_floor"),
    subtask_timeout_s: num(raw, "R-SUBTASK.timeout_seconds", 1),
    off_tier: tierIndex(str(raw, "R-OFF.pinned_tier"), "R-OFF.pinned_tier"),
    off_effort: effort(raw, "R-OFF.pinned_effort"),
  };
  if (!Array.isArray(p.floor_paths) || p.floor_paths.some((x) => typeof x !== "string"))
    throw new PolicyError("R-FLOOR-SENSITIVE.paths must be a list of patterns");
  if (!p.no_text_override) throw new PolicyError("R-FLOOR-NO-TEXT-OVERRIDE.enabled must be true");
  if (!p.efforts.includes(p.start_effort)) throw new PolicyError("start_effort must be one of efforts");
  if (p.min_confidence > 1) throw new PolicyError("R-ENGINE-CONFIDENCE.min_confidence must be <= 1");
  return p;
}

export function loadPolicy(path: string): Policy {
  return validatePolicy(parse(readFileSync(path, "utf8")));
}

/** Price table for one request, given its total input size (the tier for long requests). */
export function priceFor(t: Tier, inputTokens: number): Price {
  let p = t.price;
  for (const a of t.price_above_input_tokens) if (inputTokens > a.above) p = a;
  return p;
}
