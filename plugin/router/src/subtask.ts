/**
 * Level 2 routing (Requirement 4, policy R-SUBTASK): a sub-task handed to a fresh context.
 *
 * The child is a separate `pi --mode json -p --no-session` process that loads this same plugin with
 * ROUTER_SUBTASK=1. It receives ONLY the written spec below, never the parent's history, so its
 * cache starts cold: a cheap moment, and its own routing decision starts from the policy's start tier.
 * The parent's floor is passed on (ROUTER_MIN_TIER), so a child can never run below it.
 * Child usage is parsed from its JSON event stream and folded into the parent's receipt and into
 * Pi's own session totals with pi.appendUsage (the subagent example does not add it to the parent).
 * One child at a time (R-SUBTASK.max_concurrent): every process shares one account quota (S2).
 *
 * The spawn-and-parse pattern follows Pi's examples/extensions/subagent/index.ts (MIT, credited in
 * the README). The spec format, floor inheritance, concurrency gate and accounting are ours.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

export interface SubtaskSpec {
  goal: string;
  files?: string[];
  findings?: string;
  constraints?: string;
  acceptance?: string;
}

export interface ChildCall { provider: string; model: string; input: number; output: number; cacheRead: number; cacheWrite: number; cost: number; stopReason?: string }
export interface SubtaskResult { ok: boolean; text: string; calls: ChildCall[]; exitCode: number | null; error?: string; spec_tokens_est: number }

export function specText(s: SubtaskSpec): string {
  return [
    "You are working on a sub-task for a coding agent. You do not have the parent's conversation;",
    "this spec is everything you know. Do the work in the current repository, then reply with a short",
    "summary of what you found or changed, naming files and line numbers.",
    "", `## Goal\n${s.goal}`,
    s.files?.length ? `## Files to look at first\n${s.files.map((f) => `- ${f}`).join("\n")}` : "",
    s.findings ? `## What is already known\n${s.findings}` : "",
    s.constraints ? `## Constraints\n${s.constraints}` : "",
    s.acceptance ? `## Done when\n${s.acceptance}` : "",
  ].filter(Boolean).join("\n\n");
}

let running = 0;
const waiters: Array<() => void> = [];
async function acquire(max: number) {
  while (running >= max) await new Promise<void>((r) => waiters.push(r));
  running++;
}
function release() { running--; waiters.shift()?.(); }

export async function runSubtask(opts: {
  spec: SubtaskSpec; cwd: string; extensionPath: string; startModel: string; startEffort: string;
  env: Record<string, string>; maxConcurrent: number; timeoutS: number; signal?: AbortSignal;
}): Promise<SubtaskResult> {
  await acquire(opts.maxConcurrent);
  try {
    const text = specText(opts.spec);
    const [provider, ...rest] = opts.startModel.split("/");
    const args = ["--mode", "json", "-p", "--no-session", "--provider", provider, "--model", rest.join("/"),
      "--thinking", opts.startEffort, ...(process.env.ROUTER_GUARD_PATH ? ["-e", process.env.ROUTER_GUARD_PATH] : []), "-e", opts.extensionPath, text];
    const script = process.argv[1];
    const cmd = script && existsSync(script) ? process.execPath : "pi";
    const fullArgs = cmd === "pi" ? args : [script, ...args];
    const calls: ChildCall[] = [];
    let lastText = "";
    return await new Promise<SubtaskResult>((resolve) => {
      const proc = spawn(cmd, fullArgs, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => proc.kill("SIGTERM"), opts.timeoutS * 1000);
      opts.signal?.addEventListener("abort", () => proc.kill("SIGTERM"));
      let buf = "", err = "";
      proc.stdout.on("data", (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          try {
            const ev = JSON.parse(line);
            if (ev.type !== "message_end" || ev.message?.role !== "assistant") continue;
            const m = ev.message, u = m.usage ?? {};
            calls.push({ provider: m.provider, model: m.model, input: u.input ?? 0, output: u.output ?? 0,
              cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0, cost: u.cost?.total ?? 0, stopReason: m.stopReason });
            const t = (m.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
            if (t.trim()) lastText = t;
          } catch { /* not JSON */ }
        }
      });
      proc.stderr.on("data", (d) => { err = (err + d.toString()).slice(-4000); });
      proc.on("close", (code) => {
        clearTimeout(timer);
        resolve({ ok: code === 0 && !!lastText, text: lastText || `(sub-task produced no answer; exit ${code}) ${err.slice(-500)}`,
          calls, exitCode: code, error: code === 0 ? undefined : err.slice(-500), spec_tokens_est: Math.round(text.length / 4) });
      });
      proc.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, text: `spawn failed: ${e.message}`, calls, exitCode: null, error: e.message, spec_tokens_est: 0 }); });
    });
  } finally {
    release();
  }
}
