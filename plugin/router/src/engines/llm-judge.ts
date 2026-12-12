/**
 * Engine "llm-judge": a hosted decision model (we have no Jev key, so this stands in for it).
 * It sends the same Features the rules engine sees, as JSON, to a cheap model on an
 * OpenAI-compatible endpoint and asks for {tier, effort, confidence, rationale}.
 * It never sends task text, so injected sentences in a ticket cannot reach it.
 * It asks again only when the features that matter changed; otherwise it reuses its last answer.
 * On any error it answers "stay" with confidence 0, which the policy ignores (R-ENGINE-CONFIDENCE).
 */
import type { Advice, Engine, Features } from "./types.ts";

const SYSTEM = `You advise a model router for a coding agent. Tiers are numbered 0 (cheapest) to N-1 (strongest).
You get numeric features of the session so far. Reply with JSON only:
{"tier": <int>, "effort": "low"|"medium"|"high"|null, "confidence": <0..1>, "rationale": "<= 20 words"}
Step up when tests keep failing, commands keep failing, the same code region is edited repeatedly, or there is no progress.
Step down when recent work is green and simple. Stay otherwise. Switching model loses the warm cache, so prefer staying.`;

function signature(f: Features): string {
  return [f.tier, f.test_fail_streak, f.last_test, f.cmd_failures, f.max_region_edits,
    Math.min(f.calls_since_progress, 10), Math.min(f.calls_since_failure, 6), f.compacted].join("|");
}

export function makeJudgeEngine(opts: { baseUrl: string; apiKey: string | undefined; model: string; provider: string; timeoutMs?: number; maxTokens?: number }): Engine {
  let last: { sig: string; advice: Advice } | null = null;
  return {
    name: "llm-judge",
    async suggest(f: Features): Promise<Advice> {
      const sig = signature(f);
      if (last && last.sig === sig) return { ...last.advice, reused: true, usage: undefined };
      if (!opts.apiKey) return { engine: "llm-judge", tier: f.tier, effort: null, confidence: 0, rationale: "no API key", error: "no API key" };
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
      let usage: Advice["usage"]; // kept outside the try: a call with an unusable answer is still billed
      try {
        const res = await fetch(`${opts.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST", signal: ctrl.signal,
          headers: { "content-type": "application/json", authorization: `Bearer ${opts.apiKey}` },
          body: JSON.stringify({
            model: opts.model, max_tokens: opts.maxTokens ?? 1000, temperature: 0, // reasoning models spend part of this before they answer
            // no thinking for the judge: Model Studio uses enable_thinking, OpenAI-style APIs reasoning_effort
            ...(opts.provider === "modelstudio" ? { enable_thinking: false } : { reasoning_effort: "minimal" }),
            response_format: { type: "json_object" },
            messages: [{ role: "system", content: SYSTEM }, { role: "user", content: JSON.stringify(f) }],
          }),
        });
        const body: any = await res.json();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
        const u = body.usage ?? {};
        const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
        usage = { provider: opts.provider, model: opts.model, input: (u.prompt_tokens ?? 0) - cached,
          output: u.completion_tokens ?? 0, cacheRead: cached, cacheWrite: 0, cost: 0 };
        const content = body.choices?.[0]?.message?.content;
        if (!content) throw new Error(`empty answer (finish_reason ${body.choices?.[0]?.finish_reason})`);
        const out = JSON.parse(content);
        const tier = Number.isInteger(out.tier) ? Math.max(0, Math.min(f.n_tiers - 1, out.tier)) : f.tier;
        const conf = typeof out.confidence === "number" ? Math.max(0, Math.min(1, out.confidence)) : 0;
        const effort = ["low", "medium", "high"].includes(out.effort) ? out.effort : null;
        const advice: Advice = { engine: "llm-judge", tier, effort, confidence: conf, rationale: String(out.rationale ?? "").slice(0, 200), usage };
        last = { sig, advice };
        return advice;
      } catch (e: any) {
        return { engine: "llm-judge", tier: f.tier, effort: null, confidence: 0, rationale: "judge error: stay", error: String(e?.message ?? e), usage };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
