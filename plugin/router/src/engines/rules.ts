/**
 * Engine "rules": no LLM. A fixed, readable score over session features.
 *   trouble = test failures in a row (0.5 each, max 3) + failed commands (0.3 each)
 *           + repeated edits to one region beyond the first (0.4 each) + calls without progress (0.1 each)
 * trouble >= 1.2 → one tier up; trouble <= 0.2 with recent green evidence → one tier down; else stay.
 * Confidence grows with distance from the threshold. It never reads text.
 */
import type { Advice, Engine, Features } from "./types.ts";

export function troubleScore(f: Features): number {
  return 0.5 * Math.min(f.test_fail_streak, 3)
    + 0.3 * f.cmd_failures
    + 0.4 * Math.max(0, f.max_region_edits - 1)
    + 0.1 * f.calls_since_progress;
}

export const rulesEngine: Engine = {
  name: "rules",
  async suggest(f: Features): Promise<Advice> {
    const t = troubleScore(f);
    const top = f.n_tiers - 1;
    if (t >= 1.2 && f.tier < top) {
      return { engine: "rules", tier: f.tier + 1, effort: null, confidence: Math.min(1, 0.6 + (t - 1.2) / 2),
        rationale: `trouble score ${t.toFixed(2)} >= 1.2` };
    }
    const green = f.last_test === "pass" || f.calls_since_failure >= 4;
    if (t <= 0.2 && green && f.tier > 0) {
      return { engine: "rules", tier: f.tier - 1, effort: null, confidence: f.last_test === "pass" ? 0.8 : 0.65,
        rationale: `trouble score ${t.toFixed(2)} <= 0.2 and ${f.last_test === "pass" ? "last test run passed" : `${f.calls_since_failure} calls without a failure`}` };
    }
    return { engine: "rules", tier: f.tier, effort: null, confidence: 0.8, rationale: `trouble score ${t.toFixed(2)}: stay` };
  },
};
