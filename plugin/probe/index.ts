/**
 * Probe extension for observation experiments E1–E4 (not the router).
 *
 * Logs one JSONL record per assistant message (model, thinking level, reported usage), plus
 * model/thinking changes, compactions, cache-warming decisions and a fingerprint of every outgoing
 * provider request. Optionally runs a scripted plan of actions after a given assistant call.
 *
 * Env:
 *   PROBE_LOG   path of the JSONL log (default /experiments/probe.jsonl)
 *   PROBE_PLAN  JSON list, e.g. [{"after":3,"do":"model","to":"modelstudio/deepseek-v4-pro-0813"},
 *                               {"after":5,"do":"thinking","level":"high"},{"after":6,"do":"compact"}]
 *
 * It never modifies a request or a message: every handler returns undefined.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";

type Action =
  | { after: number; do: "model"; to: string }
  | { after: number; do: "thinking"; level: string }
  | { after: number; do: "compact" };

const LOG = process.env.PROBE_LOG ?? "/experiments/probe.jsonl";
const PLAN: Action[] = JSON.parse(process.env.PROBE_PLAN ?? "[]");

const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v ?? null)).digest("hex").slice(0, 12);
const log = (rec: Record<string, unknown>) =>
  appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), t_ms: Date.now(), ...rec }) + "\n");

export default function (pi: ExtensionAPI) {
  let call = 0; // assistant messages seen
  let request = 0; // provider requests sent

  pi.on("session_start", async (event, ctx) => {
    log({ ev: "session_start", reason: event.reason, model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
          thinking: ctx.thinkingLevel, plan: PLAN });
  });

  pi.on("before_provider_request", async (event) => {
    request += 1;
    const p = event.payload as Record<string, any>;
    const msgs: any[] = Array.isArray(p?.messages) ? p.messages : [];
    // Fingerprints let us see which part of the prefix changed between requests.
    log({ ev: "request", request, model: p?.model, n_messages: msgs.length,
          body_bytes: JSON.stringify(p).length,
          fp_system: sha(msgs[0]), fp_tools: sha(p?.tools), fp_first3: sha(msgs.slice(0, 3)),
          fp_all_but_last: sha(msgs.slice(0, -1)),
          thinking_params: { enable_thinking: p?.enable_thinking, reasoning_effort: p?.reasoning_effort,
                             thinking_budget: p?.thinking_budget } });
    return undefined;
  });

  pi.on("message_end", async (event, ctx) => {
    const m = event.message as any;
    if (m.role !== "assistant") return undefined;
    call += 1;
    const u = m.usage ?? {};
    log({ ev: "assistant", call, provider: m.provider, model: m.model, response_model: m.responseModel,
          thinking: m.thinkingLevel, stop: m.stopReason, duration_ms: m.durationMs,
          usage: { input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite,
                   reasoning: u.reasoning, total: u.totalTokens, cost: u.cost?.total },
          error: m.errorMessage });

    for (const a of PLAN.filter((x) => x.after === call)) {
      if (a.do === "model") {
        const [prov, ...rest] = a.to.split("/");
        const target = ctx.modelRegistry.find(prov, rest.join("/"));
        const ok = target ? await pi.setModel(target) : false;
        log({ ev: "action", after: call, do: "model", to: a.to, ok });
      } else if (a.do === "thinking") {
        pi.setThinkingLevel(a.level as any);
        log({ ev: "action", after: call, do: "thinking", level: a.level, now: pi.getThinkingLevel() });
      } else if (a.do === "compact") {
        log({ ev: "action", after: call, do: "compact" });
        ctx.compact({
          onComplete: () => log({ ev: "compact_done", after: call }),
          onError: (e: Error) => log({ ev: "compact_error", after: call, error: e.message }),
        });
      }
    }
    return undefined;
  });

  pi.on("model_select", async (event) => {
    log({ ev: "model_select", to: `${event.model.provider}/${event.model.id}`,
          from: event.previousModel ? `${event.previousModel.provider}/${event.previousModel.id}` : null,
          source: event.source });
  });
  pi.on("thinking_level_select", async (event) => {
    log({ ev: "thinking_select", level: event.level, previous: event.previousLevel });
  });
  pi.on("session_compact", async (event) => {
    log({ ev: "session_compact", reason: event.reason, tokensBefore: (event.compactionEntry as any)?.tokensBefore,
          fromExtension: event.fromExtension });
  });
  pi.on("cache_warming_decision", async (event) => {
    log({ ev: "cache_warming_decision", action: event.action, warmCost: event.warmCost, missCost: event.missCost });
    return undefined;
  });
}
