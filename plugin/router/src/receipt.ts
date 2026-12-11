/**
 * Cost accounting for the receipt (Requirement 7). Sums the provider's own reported usage:
 * every assistant call, plus compaction summaries (not in message_end, E4), plus sub-task children
 * and judge calls. The "pinned to A" line re-prices the same token counts at configuration A's model
 * and is labelled as an estimate: A would have taken a different path through the task.
 */
import { priceFor, type Policy } from "./policy.ts";

export interface UsageLike { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number }
export type Source = "main" | "compaction" | "subtask" | "judge";

interface Line extends UsageLike { calls: number }

export class Ledger {
  byModel = new Map<string, Line>();
  bySource = new Map<Source, Line>();
  latenciesMs: number[] = [];
  switches = 0;
  effortChanges = 0;
  errors = 0;
  pinnedEstimateUsd = 0;
  private policy: Policy | null;

  constructor(policy: Policy | null) { this.policy = policy; }

  add(source: Source, model: string, u: UsageLike, latencyMs?: number) {
    for (const [map, key] of [[this.byModel, model], [this.bySource, source]] as const) {
      const l = (map as Map<string, Line>).get(key) ?? { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
      l.calls++; l.input += u.input; l.output += u.output; l.cacheRead += u.cacheRead; l.cacheWrite += u.cacheWrite; l.cost += u.cost;
      (map as Map<string, Line>).set(key, l);
    }
    if (latencyMs !== undefined && source === "main") this.latenciesMs.push(latencyMs);
    if (this.policy) {
      // Same tokens, priced at R-OFF's pinned tier (configuration A's model), same cache hits.
      const t = this.policy.tiers[this.policy.off_tier];
      const prompt = u.input + u.cacheRead + u.cacheWrite;
      const pr = priceFor(t, prompt);
      this.pinnedEstimateUsd += (u.cacheRead * pr.cache_read + (u.input + u.cacheWrite) * pr.cache_write + u.output * pr.output) / 1e6;
    }
  }

  totals(): Line {
    const z: Line = { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    for (const l of this.byModel.values()) {
      z.calls += l.calls; z.input += l.input; z.output += l.output; z.cacheRead += l.cacheRead; z.cacheWrite += l.cacheWrite; z.cost += l.cost;
    }
    return z;
  }

  medianLatencyS(lastN?: number): number | null {
    const xs = (lastN ? this.latenciesMs.slice(-lastN) : this.latenciesMs).slice().sort((a, b) => a - b);
    if (xs.length === 0) return null;
    const m = xs.length >> 1;
    return (xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2) / 1000;
  }

  /** Split cost into cached input, uncached input and output, at the provider prices in the policy. */
  split(): { cached_input_usd: number; uncached_input_usd: number; output_usd: number } | null {
    if (!this.policy) return null;
    let c = 0, u = 0, o = 0;
    for (const [model, l] of this.byModel) {
      const t = this.policy.tiers.find((x) => x.model.endsWith(`/${model}`) || x.model === model);
      if (!t) continue;
      const avgPrompt = l.calls ? (l.input + l.cacheRead + l.cacheWrite) / l.calls : 0;
      const p = priceFor(t, avgPrompt);
      c += l.cacheRead * p.cache_read / 1e6; u += (l.input + l.cacheWrite) * p.cache_write / 1e6; o += l.output * p.output / 1e6;
    }
    return { cached_input_usd: c, uncached_input_usd: u, output_usd: o };
  }

  receipt() {
    const t = this.totals();
    const prompt = t.input + t.cacheRead + t.cacheWrite;
    return {
      model_mix: Object.fromEntries([...this.byModel].map(([m, l]) => [m, { calls: l.calls, cost_usd: round(l.cost) }])),
      by_source: Object.fromEntries([...this.bySource].map(([s, l]) => [s, { calls: l.calls, cost_usd: round(l.cost) }])),
      cost_usd: round(t.cost),
      cost_split_usd: this.split(),
      tokens: { input_uncached: t.input, cache_read: t.cacheRead, cache_write: t.cacheWrite, output: t.output },
      cache_hit_rate: prompt ? round(t.cacheRead / prompt, 4) : null,
      switches: this.switches,
      effort_changes: this.effortChanges,
      provider_errors: this.errors,
      median_latency_s: this.medianLatencyS(),
      pinned_to_A_estimate_usd: round(this.pinnedEstimateUsd),
      pinned_to_A_note: "ESTIMATE: the same token counts priced at configuration A's model; a pinned run would take a different path",
    };
  }
}

function round(x: number, d = 6) { return Math.round(x * 10 ** d) / 10 ** d; }

export function receiptText(r: ReturnType<Ledger["receipt"]>): string {
  const mix = Object.entries(r.model_mix).map(([m, v]) => `${m} ${v.calls} calls $${v.cost_usd.toFixed(4)}`).join("; ");
  return [
    `Router receipt: $${r.cost_usd.toFixed(4)} total (${mix})`,
    `cache hit ${r.cache_hit_rate === null ? "n/a" : (r.cache_hit_rate * 100).toFixed(1) + "%"}, ${r.switches} model switches, ${r.effort_changes} effort changes, ${r.provider_errors} provider errors`,
    `pinned to A's model: ~$${r.pinned_to_A_estimate_usd.toFixed(4)} (ESTIMATE, same tokens at A's prices)`,
  ].join("\n");
}
