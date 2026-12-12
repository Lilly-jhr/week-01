/**
 * Copperline model router for Pi 1.8.0 (@earendil-works/pi-coding-agent).
 *
 * Level 1, per LLM call: after each turn (turn_end, after the tools ran) and before the first call
 * (before_agent_start) it builds session Features, asks the configured engine for advice, applies
 * policy/policy.yaml (src/decide.ts) and sets the model and thinking level with pi.setModel /
 * pi.setThinkingLevel. Pi re-reads the model before every request, so the change applies to the very
 * next call (E3; every decision record also checks it: `applied`).
 * Level 2, per sub-task: the `subtask` tool (src/subtask.ts).
 *
 * It never rewrites a message. Its one before_provider_request handler only adds Google's documented
 * placeholder thought signature to Gemini tool-call parts that have none (see below). Pi's own
 * context management and compaction are left alone; a compaction is treated as a cache reset.
 *
 * Config (environment only; swapping the engine changes no policy):
 *   ROUTER_ENGINE=rules|llm-judge   ROUTER_OFF=1   ROUTER_POLICY=<path>   ROUTER_TRACE_DIR=<dir>
 *   ROUTER_JUDGE_MODEL, ROUTER_JUDGE_BASE_URL (llm-judge)   ROUTER_SUBTASK, ROUTER_MIN_TIER (set for children)
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { appendFileSync, mkdirSync, readFileSync, existsSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { loadPolicy, priceFor, type Effort, type Policy } from "./src/policy.ts";
import { estimateSwitch, isWarm, type CacheState } from "./src/estimator.ts";
import { Signals } from "./src/signals.ts";
import { decide, errorKind, failoverTier, type Decision } from "./src/decide.ts";
import { rulesEngine } from "./src/engines/rules.ts";
import { makeJudgeEngine } from "./src/engines/llm-judge.ts";
import type { Advice, Engine, Features } from "./src/engines/types.ts";
import { Ledger, receiptText } from "./src/receipt.ts";
import { runSubtask } from "./src/subtask.ts";

const GEMINI_PLACEHOLDER_SIGNATURE = "skip_thought_signature_validator";
const HERE = (() => { try { return dirname(fileURLToPath(import.meta.url)); } catch { return process.env.ROUTER_HOME ?? process.cwd(); } })();
const PLUGIN_VERSION = (() => { try { return JSON.parse(readFileSync(join(HERE, "package.json"), "utf8")).version; } catch { return "unknown"; } })();

function piVersion(): string {
  let d = ""; try { d = dirname(realpathSync(process.argv[1] ?? "")); } catch { d = dirname(process.argv[1] ?? ""); }
  for (let i = 0; i < 6 && d && d !== "/"; i++, d = dirname(d)) {
    try {
      const pj = JSON.parse(readFileSync(join(d, "package.json"), "utf8"));
      if (pj.name === "@earendil-works/pi-coding-agent") return pj.version;
    } catch { /* keep walking */ }
  }
  return "unknown";
}

interface PendingDecision { rec: Record<string, any>; model: string }

export default function router(pi: ExtensionAPI) {
  const env = process.env;
  const isChild = env.ROUTER_SUBTASK === "1";
  const policyPath = env.ROUTER_POLICY ?? join(HERE, "..", "..", "policy", "policy.yaml");
  let policy: Policy | null = null;
  let policyError: string | null = null;
  try { policy = loadPolicy(policyPath); } catch (e: any) { policyError = String(e?.message ?? e); }

  pi.registerFlag("route-off", { type: "boolean", default: false, description: "Start with routing off (R-OFF): one pinned model" });

  const engineName = env.ROUTER_ENGINE ?? "rules";
  const engine: Engine = engineName === "llm-judge"
    ? makeJudgeEngine({ baseUrl: env.ROUTER_JUDGE_BASE_URL ?? "https://api.meta.ai/v1",
        apiKey: env.META_API_KEY, model: env.ROUTER_JUDGE_MODEL ?? "muse-ember-1.1", provider: "meta" })
    : rulesEngine;

  const nTiers = policy?.tiers.length ?? 0;
  const S = {
    placeholderSignatures: 0, // Gemini tool-call parts given Google's placeholder thought signature
    blockedUntil: [] as number[], // per tier: skip until this time (ms) after a quota error (R-FAILOVER)
    off: !!policyError || env.ROUTER_OFF === "1",
    started: false,
    tier: policy?.start_tier ?? 0,
    effort: (policy?.start_effort ?? "medium") as Effort,
    call: 0,
    callsSinceSwitch: 999,
    cache: Array.from({ length: nTiers }, (): CacheState => ({ lastCallMs: null, lastPromptTokens: 0 })),
    coldAll: false,
    compactedSinceCall: false,
    lastPrompt: 0,
    lastOutput: 0,
    thinkingTokens: new Map<string, number>(), // per model: its thinking blocks still in the history
    outputs: [] as number[],
    growth: 0,
    inheritedFloor: -1,
    decisions: [] as Decision[] & any[],
    pending: null as PendingDecision | null,
    seq: 0,
    errKind: null as string | null,
    errCount: 0,
  };
  if (policy && env.ROUTER_MIN_TIER) {
    const i = policy.tiers.findIndex((t) => t.name === env.ROUTER_MIN_TIER);
    S.inheritedFloor = i >= 0 ? i : policy.floor_tier; // unknown name: fail closed to the floor tier
  }
  const signals = new Signals(policy?.floor_paths ?? [], policy?.stepup_cmdfail_window ?? 6, policy?.reedit_region_lines ?? 20);
  const ledger = new Ledger(policy);

  // ── Trace file ────────────────────────────────────────────────────────────────────────────
  const traceDir = env.ROUTER_TRACE_DIR ?? join(homedir(), ".pi", "router-traces");
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}${isChild ? "-sub" : ""}`;
  const traceFile = join(traceDir, `router-${runId}.jsonl`);
  const write = (rec: Record<string, unknown>) => {
    try { mkdirSync(traceDir, { recursive: true }); appendFileSync(traceFile, JSON.stringify({ ts: new Date().toISOString(), run_id: runId, ...rec }) + "\n"); }
    catch { /* tracing must never break the agent */ }
  };

  const tierOfModel = (provider: string, id: string) => policy ? policy.tiers.findIndex((t) => t.model === `${provider}/${id}`) : -1;
  const floorTier = () => {
    if (!policy) return -1;
    const touched = signals.touchedSensitive.length > 0 ? policy.floor_tier : -1;
    return Math.max(touched, policy.subtask_inherit_floor ? S.inheritedFloor : -1);
  };

  function features(nowMs: number): Features {
    const p = policy!;
    return {
      call: S.call + 1, tier: S.tier, n_tiers: p.tiers.length, effort: S.effort,
      prompt_tokens: S.lastPrompt,
      test_fail_streak: signals.testFailStreak, last_test: signals.lastTest,
      cmd_failures: signals.cmdFailures(), max_region_edits: signals.maxRegionEdits(),
      calls_since_progress: signals.callsSinceProgress, calls_since_failure: signals.callsSinceFailure,
      files_changed: signals.filesChanged,
      spent_usd: ledger.totals().cost, ceil_usd: p.ceil_usd,
      latency_median_s: ledger.latenciesMs.length >= p.latency_window ? ledger.medianLatencyS(p.latency_window) : null,
      calls_since_switch: S.callsSinceSwitch,
      cache_warm: isWarm(p, S.tier, S.cache[S.tier], nowMs, S.coldAll),
      compacted: S.compactedSinceCall, subtask: isChild,
    };
  }

  async function apply(ctx: ExtensionContext, tier: number, effort: Effort): Promise<{ ok: boolean; error?: string }> {
    const p = policy!;
    const [prov, ...rest] = p.tiers[tier].model.split("/");
    const cur = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "";
    let ok = true, error: string | undefined;
    if (cur !== p.tiers[tier].model) {
      const target = ctx.modelRegistry.find(prov, rest.join("/"));
      if (!target) { ok = false; error = `model ${p.tiers[tier].model} not in Pi's registry`; }
      else if (!(await pi.setModel(target))) { ok = false; error = `setModel(${p.tiers[tier].model}) refused (no API key?)`; }
    }
    if (ok && pi.getThinkingLevel() !== effort) pi.setThinkingLevel(effort as any);
    return { ok, error };
  }

  /** One routing decision for the next call. `kind` is start (first call) or turn (after a turn). */
  /** R-FAILOVER: a tier that answered with a quota error is skipped until its cooldown ends. */
  const isBlocked = (t: number) => (S.blockedUntil[t] ?? 0) > Date.now();
  function routeAround(want: number, cur: number): number | null {
    if (!isBlocked(want)) return want;
    const lo = Math.max(0, floorTier());
    if (cur >= lo && !isBlocked(cur)) return cur;
    for (let t = want + 1; t < nTiers; t++) if (!isBlocked(t)) return t;
    for (let t = want - 1; t >= lo; t--) if (!isBlocked(t)) return t;
    return null;
  }

  async function route(ctx: ExtensionContext, kind: "start" | "turn") {
    if (!policy) return;
    const now = Date.now();
    const nextPrompt = S.lastPrompt + S.lastOutput + S.growth;
    // Pi re-sends thinking blocks only to the model that wrote them (transform-messages.ts; seen in
    // the smoke trial: a switch shrank the prompt by the old model's thinking, a step back restored it).
    const curThinking = S.thinkingTokens.get(policy.tiers[S.tier].model) ?? 0;
    const promptForTier = policy.tiers.map((t) => Math.max(0, nextPrompt - curThinking + (S.thinkingTokens.get(t.model) ?? 0)));
    const avgOut = S.outputs.length ? S.outputs.reduce((a, b) => a + b, 0) / S.outputs.length : 500;
    const estimate = (to: number) => estimateSwitch(policy!, S.tier, to, {
      nowMs: now, nextPromptTokens: nextPrompt, expectedOutputTokens: Math.round(avgOut), cache: S.cache, coldAll: S.coldAll,
      promptForTier,
    }, Math.max(1, S.lastOutput + S.growth));
    const f = features(now);
    let advice: Advice;
    let d: Decision;
    if (kind === "start") {
      advice = { engine: "none", tier: policy.start_tier, effort: null, confidence: 1, rationale: "first call of the task" };
      const floor = floorTier();
      const tier = S.off ? policy.off_tier : Math.max(policy.start_tier, floor);
      d = { tier, effort: S.off ? policy.off_effort : policy.start_effort,
        rule: S.off ? "R-OFF" : tier > policy.start_tier ? (isChild ? "R-SUBTASK" : "R-FLOOR-SENSITIVE") : isChild ? "R-SUBTASK" : "START",
        reason: S.off ? "routing is off: pinned model" : isChild ? `sub-task starts fresh on ${policy.tiers[tier].name} (cold cache: a cheap moment)` : `task starts on ${policy.tiers[tier].name}`,
        candidate_tier: policy.start_tier, fired_stepup: null, blocked_by: null, estimate: estimate(tier) };
    } else {
      advice = S.off ? { engine: "none", tier: S.tier, effort: null, confidence: 0, rationale: "routing off" } : await engine.suggest(f);
      if (advice.usage) {
        const t = policy.tiers.find((x) => x.model.endsWith(`/${advice.usage!.model}`)) ?? policy.tiers[0];
        const pr = priceFor(t, advice.usage.input + advice.usage.cacheRead);
        advice.usage.cost = (advice.usage.input * pr.cache_write + advice.usage.cacheRead * pr.cache_read + advice.usage.output * pr.output) / 1e6;
        ledger.add("judge", `${advice.usage.provider}/${advice.usage.model}`, advice.usage);
        pi.appendUsage({ kind: "router_judge", provider: advice.usage.provider, model: advice.usage.model, note: "router llm-judge advice",
          usage: toPiUsage(advice.usage) } as any);
      }
      d = decide({ policy, off: S.off, tier: S.tier, effort: S.effort, features: f, advice, floorTier: floorTier(), estimate });
    }
    if (!S.off) {
      const alt = routeAround(d.tier, S.tier);
      if (alt !== null && alt !== d.tier) {
        d = { ...d, tier: alt, effort: alt !== S.tier ? policy.start_effort : d.effort, rule: "R-FAILOVER", blocked_by: "R-FAILOVER",
          reason: `${policy.tiers[d.tier].model} is skipped after a quota error (${d.rule}: ${d.reason}); using ${policy.tiers[alt].model}` };
      }
    }
    const from = { tier: policy.tiers[S.tier].name, model: policy.tiers[S.tier].model, effort: S.effort };
    const switched = d.tier !== S.tier && kind === "turn";
    const effortChanged = d.effort !== S.effort && kind === "turn";
    const res = await apply(ctx, d.tier, d.effort);
    if (res.ok) {
      if (switched) { S.callsSinceSwitch = 0; ledger.switches++; }
      if (effortChanged) ledger.effortChanges++;
      S.tier = d.tier; S.effort = d.effort;
      if (d.fired_stepup && (switched || effortChanged)) signals.consume(d.fired_stepup);
    }
    S.seq++;
    const rec = {
      kind: "decision", decision_id: `${runId}#${S.seq}`, call: S.call + 1, trigger: kind,
      engine: { name: kind === "start" ? "none" : engine.name, inputs: f, output: advice },
      rule: d.rule, reason: d.reason, fired_stepup: d.fired_stepup, blocked_by: d.blocked_by,
      gemini_placeholder_signatures: S.placeholderSignatures,
      candidate_tier: policy.tiers[d.candidate_tier]?.name,
      from, to: { tier: policy.tiers[d.tier].name, model: policy.tiers[d.tier].model, effort: d.effort },
      switched, effort_changed: effortChanged, applied_ok: res.ok, apply_error: res.error ?? null,
      floor: { tier: floorTier() >= 0 ? policy.tiers[floorTier()].name : null, sensitive_paths: signals.touchedSensitive.slice(0, 10) },
      estimate: d.estimate, next_prompt_tokens_est: nextPrompt,
      thinking_tokens_in_history: Object.fromEntries(S.thinkingTokens),
    };
    S.decisions.push({ ...d, rec });
    if (S.pending) flushPending(null);
    S.pending = { rec, model: policy.tiers[d.tier].model };
  }

  function toPiUsage(u: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number }) {
    return { input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite,
      totalTokens: u.input + u.output + u.cacheRead + u.cacheWrite,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: u.cost } };
  }

  function flushPending(actual: Record<string, unknown> | null) {
    if (!S.pending) return;
    const { rec } = S.pending;
    const est = rec.estimate?.switch && rec.switched ? rec.estimate.switch : rec.estimate?.stay;
    write({ ...rec, usage: actual, estimate_error_usd: actual && est ? (actual as any).cost - est.usd : null });
    S.pending = null;
  }

  // ── Events ────────────────────────────────────────────────────────────────────────────────
  pi.on("session_start", async (event, ctx) => {
    if (pi.getFlag("route-off") === true) S.off = true;
    write({ kind: "session_start", reason: event.reason, plugin: "copperline-router", plugin_version: PLUGIN_VERSION,
      pi_version: piVersion(), policy_path: policyPath, policy_version: policy?.version ?? null, policy_error: policyError,
      engine: engineName, off: S.off, subtask: isChild, parent_decision: env.ROUTER_PARENT_DECISION ?? null,
      inherited_floor: S.inheritedFloor >= 0 && policy ? policy.tiers[S.inheritedFloor].name : null,
      start_model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null, trace_file: traceFile, cwd: ctx.cwd });
    if (policyError) ctx.ui.notify(`Router: policy invalid, routing OFF (${policyError})`, "error");
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    if (!policy) {
      // Fail closed without a policy: pin ROUTER_PINNED_MODEL if given, else leave Pi's model alone.
      const pin = env.ROUTER_PINNED_MODEL;
      if (pin) { const [p, ...r] = pin.split("/"); const m = ctx.modelRegistry.find(p, r.join("/")); if (m) await pi.setModel(m); }
      return;
    }
    if (S.started) return;
    S.started = true;
    const cur = ctx.model ? tierOfModel(ctx.model.provider, ctx.model.id) : -1;
    if (cur >= 0) S.tier = cur;
    await route(ctx, "start");
  });

  pi.on("tool_result", async (event) => {
    const text = (event.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").slice(-20000);
    signals.onToolResult(event.toolName, event.input ?? {}, !!event.isError, text, (event as any).details?.firstChangedLine);
    return undefined;
  });

  pi.on("message_end", async (event, ctx) => {
    const m = event.message as any;
    if (m.role !== "assistant" || !policy) return undefined;
    S.call++;
    S.callsSinceSwitch++;
    signals.onCall();
    const u = m.usage ?? {};
    const usage = { input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0, cost: u.cost?.total ?? 0 };
    const key = `${m.provider}/${m.model}`;
    const thinkChars = (m.content ?? []).filter((c: any) => c.type === "thinking").reduce((a: number, c: any) => a + String(c.thinking ?? "").length, 0);
    if (thinkChars > 0) S.thinkingTokens.set(key, (S.thinkingTokens.get(key) ?? 0) + Math.round(thinkChars / 4));
    ledger.add("main", key, usage, typeof m.durationMs === "number" ? m.durationMs : undefined);
    if (m.stopReason === "error") ledger.errors++;
    const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
    const t = tierOfModel(m.provider, m.model);
    if (t >= 0 && prompt > 0) S.cache[t] = { lastCallMs: Date.now(), lastPromptTokens: prompt };
    if (prompt > 0) { S.lastPrompt = prompt; S.lastOutput = usage.output; S.outputs.push(usage.output); if (S.outputs.length > 5) S.outputs.shift(); }
    S.coldAll = false; S.compactedSinceCall = false; S.growth = 0;
    const actual = { provider: m.provider, model: m.model, ...usage, prompt_tokens: prompt,
      cache_hit: prompt ? usage.cacheRead / prompt : null, stop_reason: m.stopReason, duration_ms: m.durationMs ?? null,
      error: m.errorMessage ?? null, applied: S.pending ? S.pending.model === key : null };
    flushPending(actual);
    if (m.stopReason === "error") await onProviderError(ctx, m.errorMessage);
    else { S.errKind = null; S.errCount = 0; }
    return undefined;
  });

  /** R-FAILOVER. Pi backs off and retries on its own; it re-reads the model before the retry. */
  async function onProviderError(ctx: ExtensionContext, message: string | undefined) {
    if (!policy) return;
    const kind = errorKind(message);
    S.errCount = S.errKind === kind ? S.errCount + 1 : 1;
    S.errKind = kind;
    const errCount = S.errCount;
    if (kind === "quota") {
      const forTask = /insufficient_quota|free quota has been exhausted|per.?day|usage limit reached|available balance|out of budget/i.test(String(message ?? ""));
      S.blockedUntil[S.tier] = forTask ? Infinity : Date.now() + policy.quota_cooldown_s * 1000;
    }
    const raw = S.off ? null : failoverTier(policy, S.tier, floorTier(), kind, S.errCount);
    const target = raw === null ? null : routeAround(raw, S.tier);
    const from = { tier: policy.tiers[S.tier].name, model: policy.tiers[S.tier].model, effort: S.effort };
    let res: { ok: boolean; error?: string } = { ok: true };
    // Pi 1.8.0 retries 429/5xx by itself (and re-reads the model first), but not quota or 413
    // errors: for those the run would end here. After switching, queue one follow-up so it goes on.
    const piRetries = kind === "rate_limit" || kind === "overload";
    let resumed = false;
    if (target !== null) {
      res = await apply(ctx, target, policy.start_effort);
      if (res.ok) {
        S.tier = target; S.effort = policy.start_effort; S.callsSinceSwitch = 0; ledger.switches++; S.errCount = 0; S.errKind = null;
        if (!piRetries) {
          pi.sendMessage({ customType: "router-failover", display: true,
            content: `[router] The last model call failed (${kind}) and the router switched to ${policy.tiers[target].model}. Continue the task from where you stopped.` },
            { triggerTurn: true, deliverAs: "followUp" });
          resumed = true;
        }
      }
    }
    S.seq++;
    write({ kind: "decision", decision_id: `${runId}#${S.seq}`, call: S.call + 1, trigger: "provider_error",
      engine: { name: "none", inputs: null, output: null }, rule: target !== null ? "R-FAILOVER" : "RETRY",
      reason: target !== null ? `${kind} error ${errCount} time(s) on ${from.model}: switch to ${policy.tiers[target].model}`
        : `${kind} error on ${from.model} (${S.errCount} in a row): Pi backs off and retries the same model`,
      error: String(message ?? "").slice(0, 300), error_kind: kind,
      from, to: { tier: policy.tiers[S.tier].name, model: policy.tiers[S.tier].model, effort: S.effort },
      switched: target !== null && res.ok, effort_changed: false, applied_ok: res.ok, apply_error: res.error ?? null,
      pi_retries: piRetries, resumed,
      floor: { tier: floorTier() >= 0 ? policy.tiers[floorTier()].name : null, sensitive_paths: signals.touchedSensitive.slice(0, 10) },
      estimate: null, usage: null });
  }

  pi.on("turn_end", async (event, ctx) => {
    if (!policy) return undefined;
    const m = event.message as any;
    // New tool output joins the prefix of the next call: estimate its size (chars / 4).
    S.growth = (event.toolResults ?? []).reduce((a: number, r: any) =>
      a + Math.round(JSON.stringify(r.content ?? "").length / 4), 0);
    if (m?.role === "assistant" && m.stopReason === "toolUse") await route(ctx, "turn");
    return undefined;
  });

  /**
   * Gemini 3+ rejects a request whose tool calls lack a thought signature (HTTP 400). Pi 1.8.0 sends a
   * signature back only to the model that wrote it, so after any switch to a Gemini model the earlier
   * tool calls have none. Google documents a placeholder signature for history from another model
   * (aistudio.google.com/docs/thought-signatures). We add it to those parts and change nothing else.
   * Seen in the Best smoke trial of 12 Dec: Ember -> gemini-3.8-flash failed on its first call.
   */
  pi.on("before_provider_request", (event) => {
    const p: any = event.payload;
    if (!p || !Array.isArray(p.contents)) return undefined; // not a Google generateContent request
    let n = 0;
    for (const c of p.contents) {
      if (c?.role !== "model" || !Array.isArray(c.parts)) continue;
      for (const part of c.parts) if (part?.functionCall && !part.thoughtSignature) { part.thoughtSignature = GEMINI_PLACEHOLDER_SIGNATURE; n++; }
    }
    if (!n) return undefined;
    S.placeholderSignatures += n;
    return p;
  });

  pi.on("session_compact", async (event) => {
    S.coldAll = true; S.compactedSinceCall = true; // a compaction is a cache reset for every model
    S.thinkingTokens.clear(); // summarised turns no longer carry their thinking blocks
    const e = event.compactionEntry as any;
    if (e?.usage) {
      const u = e.usage;
      ledger.add("compaction", "compaction-summary", { input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0, cost: u.cost?.total ?? 0 });
    }
    write({ kind: "compaction", reason: event.reason, tokens_before: e?.tokensBefore ?? null, usage: e?.usage ?? null,
      note: "every model's cache now counts as cold; the next switch is cheap" });
  });

  pi.on("agent_end", async (event, ctx) => {
    flushPending(null);
    const r = ledger.receipt();
    const last = [...(event.messages ?? [])].reverse().find((x: any) => x.role === "assistant") as any;
    write({ kind: "receipt", ...r, final_stop_reason: last?.stopReason ?? null, decisions: S.seq, policy_version: policy?.version ?? null });
    try { writeFileSync(join(traceDir, `receipt-${runId}.txt`), receiptText(r) + "\n"); } catch { /* ignore */ }
    ctx.ui.notify(receiptText(r), "info");
  });

  // ── /route: explain, switch off, switch on ────────────────────────────────────────────────
  pi.registerCommand("route", {
    description: "Explain the router's latest decisions (/route [N]), or /route off | /route on",
    handler: async (args, ctx) => {
      const a = args.trim();
      if (a === "off" || a === "on") {
        S.off = a === "off";
        if (policy) await apply(ctx, S.off ? policy.off_tier : S.tier, S.off ? policy.off_effort : S.effort);
        if (policy && S.off) { S.tier = policy.off_tier; S.effort = policy.off_effort; }
        write({ kind: "route_command", action: a });
        ctx.ui.notify(S.off ? `Routing OFF: pinned to ${policy?.tiers[policy.off_tier].model ?? env.ROUTER_PINNED_MODEL ?? "current model"} until /route on` : "Routing ON", "info");
        return;
      }
      const n = Math.max(1, parseInt(a || "5", 10) || 5);
      const lines = S.decisions.slice(-n).map((d: any) => {
        const r = d.rec, e = r.estimate;
        const cost = e?.switch ? `stay ~$${e.stay.usd.toFixed(4)} vs switch ~$${e.switch.usd.toFixed(4)}` : e?.stay ? `next call ~$${e.stay.usd.toFixed(4)}` : "not priced: provider error";
        return `call ${r.call}: ${r.to.model} (${r.to.effort}) — ${r.rule}: ${r.reason} [${cost}]`;
      });
      ctx.ui.notify(lines.length ? lines.join("\n") : "No routing decisions yet.", "info");
    },
  });

  // ── Level 2: sub-tasks with a written spec ────────────────────────────────────────────────
  if (!isChild && policy) {
    let extPath = join(HERE, "index.ts");
    if (!existsSync(extPath)) extPath = env.ROUTER_EXTENSION_PATH ?? extPath;
    pi.registerTool({
      name: "subtask",
      label: "Sub-task",
      description: "Hand a self-contained piece of work (for example: find where a behaviour is implemented, or reproduce a bug) to a fresh agent with its own context. It sees only the spec you write, not this conversation, so include the goal, the files to start from, what you already know, constraints, and how to tell it is done. Returns the sub-agent's summary.",
      parameters: Type.Object({
        goal: Type.String({ description: "What the sub-task must achieve" }),
        files: Type.Optional(Type.Array(Type.String(), { description: "Files or directories to start from" })),
        findings: Type.Optional(Type.String({ description: "What is already known, so it need not be rediscovered" })),
        constraints: Type.Optional(Type.String({ description: "What it must not do" })),
        acceptance: Type.Optional(Type.String({ description: "How to tell the sub-task is done" })),
      }),
      async execute(_id, params, signal, _onUpdate, ctx) {
        const p = policy!;
        const floor = floorTier();
        const startTier = Math.max(p.start_tier, floor);
        const parent = S.decisions.length ? S.decisions[S.decisions.length - 1].rec.decision_id : null;
        write({ kind: "subtask_start", spec: params, parent_decision: parent, start_tier: p.tiers[startTier].name,
          inherited_floor: floor >= 0 ? p.tiers[floor].name : null,
          context_note: "child gets only the spec (fresh context, cold cache); none of the parent's history" });
        const res = await runSubtask({
          spec: params as any, cwd: ctx.cwd, extensionPath: extPath, startModel: p.tiers[startTier].model,
          startEffort: p.start_effort, maxConcurrent: p.subtask_max_concurrent, timeoutS: p.subtask_timeout_s, signal,
          env: { ROUTER_SUBTASK: "1", ROUTER_PARENT_DECISION: parent ?? "", ROUTER_TRACE_DIR: traceDir, ROUTER_ENGINE: engineName,
            ROUTER_POLICY: policyPath, ROUTER_OFF: S.off ? "1" : "0", ...(floor >= 0 ? { ROUTER_MIN_TIER: p.tiers[floor].name } : {}) },
        });
        let cost = 0;
        for (const c of res.calls) {
          cost += c.cost;
          ledger.add("subtask", `${c.provider}/${c.model}`, c);
          pi.appendUsage({ kind: "subtask", provider: c.provider, model: c.model, note: "router sub-task child", usage: toPiUsage(c) } as any);
        }
        write({ kind: "subtask_end", parent_decision: parent, ok: res.ok, exit_code: res.exitCode, calls: res.calls.length,
          models: [...new Set(res.calls.map((c) => `${c.provider}/${c.model}`))], cost_usd: cost, spec_tokens_est: res.spec_tokens_est,
          error: res.error ?? null });
        return { content: [{ type: "text", text: res.text }], details: { calls: res.calls.length, cost_usd: cost, ok: res.ok } };
      },
    } as any);
  }
}
