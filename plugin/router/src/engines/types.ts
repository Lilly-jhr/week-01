/**
 * The interface every decision engine implements (Requirement 2). An engine sees only Features:
 * counts and flags from the session, never task text, file contents or tool output.
 * Its answer is advice. policy/decide.ts applies the policy rules and the floors after it.
 */
export interface Features {
  call: number;               // index of the call being decided (1-based)
  tier: number;               // current tier index (0 = cheapest)
  n_tiers: number;
  effort: string;
  prompt_tokens: number;      // prompt size of the last call
  test_fail_streak: number;   // failed test runs in a row
  last_test: "pass" | "fail" | null;
  cmd_failures: number;       // failed shell commands among the recent ones
  max_region_edits: number;   // most edits to one file region
  calls_since_progress: number;
  calls_since_failure: number;
  files_changed: number;
  spent_usd: number;
  ceil_usd: number;
  latency_median_s: number | null;
  calls_since_switch: number;
  cache_warm: boolean;        // is the current model's cache warm right now
  compacted: boolean;         // a compaction happened since the last call
  subtask: boolean;           // this process is a sub-task child
}

export interface EngineUsage { provider: string; model: string; input: number; output: number; cacheRead: number; cacheWrite: number; cost: number }

export interface Advice {
  engine: string;
  tier: number;               // suggested tier index
  effort: string | null;      // suggested effort, or null for "no opinion"
  confidence: number;         // 0..1
  rationale: string;
  reused?: boolean;           // the engine reused its last answer (no new evidence)
  usage?: EngineUsage;        // cost of producing this advice, if it called a model
  error?: string;
}

export interface Engine {
  name: string;
  suggest(f: Features): Promise<Advice>;
}
