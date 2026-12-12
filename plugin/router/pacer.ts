/**
 * Pacer: keeps Pi inside a model's free-tier per-minute limits. Loaded the same way in every
 * configuration (A, B and Best), so it is part of the harness, not of the router.
 *
 * Why: Gemini's free tier allows 15 requests and 250K tokens a minute for gemini-3.5-flash-lite, and a
 * Pi call on a SWE task sends ~50K tokens. Gemini answers an over-limit call with HTTP 429 "Quota
 * exceeded", which Pi 1.8.0 does not retry (its NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN), so the
 * run would simply end. The pacer:
 *   1. before each request, waits until the last 60 s of requests to this model leave room for one
 *      more request and for its estimated tokens (chars / 4 of the request), at 90% of rpm and 85% of tpm;
 *   2. if a per-minute 429 still arrives, waits the delay the provider asks for and, when
 *      PACER_RESUME=1 (A and B; in Best the router's R-FAILOVER does this), queues one follow-up so the
 *      run continues. A per-day limit is not waited out: the run ends and counts as an infra error.
 * It never changes a request. Every wait is written to $PACER_TRACE_DIR/pacer-<pid>.jsonl.
 *
 * Config (environment): PACER_LIMITS (path to rate-limits.json; default ../../pi-config/rate-limits.json
 * from this file), PACER_TRACE_DIR, PACER_RESUME.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Limit = { rpm: number; tpm: number; rpd: number | null };
const WINDOW_MS = 60_000;
const RPM_SHARE = 0.9, TPM_SHARE = 0.85;
const MAX_WAIT_MS = 180_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function pacer(pi: ExtensionAPI) {
  const env = process.env;
  const here = dirname(fileURLToPath(import.meta.url));
  const limitsPath = env.PACER_LIMITS ?? join(here, "..", "..", "pi-config", "rate-limits.json");
  let limits: Record<string, Limit> = {};
  let loadError: string | null = null;
  try { limits = JSON.parse(readFileSync(limitsPath, "utf8")); } catch (e: any) { loadError = String(e?.message ?? e); }
  const traceDir = env.PACER_TRACE_DIR ?? join(env.HOME ?? "/tmp", ".pi", "pacer-traces");
  const traceFile = join(traceDir, `pacer-${process.pid}.jsonl`);
  const write = (rec: object) => {
    try { mkdirSync(traceDir, { recursive: true }); appendFileSync(traceFile, JSON.stringify({ ts: new Date().toISOString(), ...rec }) + "\n"); } catch { /* never break a run */ }
  };
  const resume = env.PACER_RESUME === "1";
  // Per model: requests sent in the last minute, with tokens (estimate, replaced by usage when known).
  const sent = new Map<string, { t: number; tokens: number }[]>();
  let lastKey: string | null = null;
  let totalWaitMs = 0, waits = 0, resumes = 0;

  pi.on("session_start", async () => write({ kind: "pacer_start", limits_file: limitsPath, load_error: loadError, resume, models: Object.keys(limits).filter((k) => !k.startsWith("_")) }));

  pi.on("before_provider_request", async (event, ctx) => {
    const key = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null;
    lastKey = key;
    const lim = key ? limits[key] : undefined;
    if (!key || !lim) return undefined;
    const est = Math.ceil(JSON.stringify(event.payload ?? "").length / 4);
    const list = sent.get(key) ?? [];
    sent.set(key, list);
    const start = Date.now();
    for (;;) {
      const now = Date.now();
      while (list.length && now - list[0].t >= WINDOW_MS) list.shift();
      const tokens = list.reduce((a, x) => a + x.tokens, 0);
      const roomReq = list.length + 1 <= Math.max(1, Math.floor(lim.rpm * RPM_SHARE));
      const roomTok = list.length === 0 || tokens + est <= lim.tpm * TPM_SHARE;
      if ((roomReq && roomTok) || now - start >= MAX_WAIT_MS) {
        const waited = now - start;
        if (waited > 0) { waits++; totalWaitMs += waited; write({ kind: "wait", model: key, waited_ms: waited, est_tokens: est, window_requests: list.length, window_tokens: tokens, limit: lim, gave_up: !(roomReq && roomTok) }); }
        list.push({ t: now, tokens: est });
        return undefined; // the request itself is never changed
      }
      await sleep(Math.max(250, WINDOW_MS - (now - list[0].t) + 250));
    }
  });

  pi.on("message_end", async (event) => {
    const m = event.message as any;
    if (m?.role !== "assistant") return undefined;
    const key = m.provider && m.model ? `${m.provider}/${m.model}` : lastKey;
    const list = key ? sent.get(key) : undefined;
    if (list?.length && m.usage) {
      const u = m.usage;
      const actual = (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0) + (u.output ?? 0);
      if (actual > 0) list[list.length - 1].tokens = actual;
    }
    if (m.stopReason !== "error") return undefined;
    const msg = String(m.errorMessage ?? "");
    if (!/\b429\b|quota exceeded|exceeded your current quota|rate.?limit/i.test(msg)) return undefined;
    const perDay = /per.?day|PerDay/i.test(msg);
    const delay = /retry in ([0-9.]+)s/i.exec(msg);
    const waitMs = delay ? Math.ceil(parseFloat(delay[1]) * 1000) + 1000 : 30_000;
    const willResume = resume && !perDay && waitMs <= MAX_WAIT_MS;
    write({ kind: "limit_error", model: key, per_day: perDay, retry_after_ms: delay ? waitMs : null, resume: willResume, error: msg.slice(0, 300) });
    if (!willResume) return undefined;
    await sleep(waitMs);
    resumes++;
    pi.sendMessage({ customType: "pacer-resume", display: true,
      content: "[harness] The last model call hit the provider's per-minute limit. Continue the task from where you stopped." },
      { triggerTurn: true, deliverAs: "followUp" });
    return undefined;
  });

  pi.on("agent_end", async () => write({ kind: "pacer_summary", waits, total_wait_ms: totalWaitMs, resumes }));
}
