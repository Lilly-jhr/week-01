/**
 * Guard: keeps provider keys and other secrets out of the agent's reach, and so out of the session, the
 * model providers' logs and the repository. Loaded first, in every configuration. It does no routing.
 *
 * Why: in one held-out run a failing test printed its environment, and our Gemini key went into the
 * session and to the model with it (FAILURES.md). Three layers, each covering a hole in the one before:
 *   1. shell commands run without the secret environment variables. Pi itself keeps them for its API calls;
 *   2. tool calls that name a secret file (.env, private keys, /proc/<pid>/environ, ...) are blocked;
 *   3. any known secret value, or text shaped like a real key, is replaced in every tool result before
 *      it reaches the session or a model.
 * What it cannot stop: a command that reads a secret by an indirect path and encodes or sends it itself.
 * The full answer is a key proxy outside the container (KNOWN_GAPS.md).
 *
 * Traces: $GUARD_TRACE_DIR/guard-<pid>.jsonl, with variable names and counts, never a value.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBashTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { blockedReason, isSecretName, redact, scrubEnv, secretsFrom } from "./src/secrets.ts";

export default function guard(pi: ExtensionAPI) {
  const secrets = secretsFrom(process.env);
  const dir = process.env.GUARD_TRACE_DIR;
  const write = (rec: object) => {
    if (!dir) return;
    try { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, `guard-${process.pid}.jsonl`), JSON.stringify({ ts: new Date().toISOString(), ...rec }) + "\n"); } catch { /* never break a run */ }
  };
  // Sub-task children are separate Pi processes: src/subtask.ts loads the guard there too.
  process.env.ROUTER_GUARD_PATH = fileURLToPath(import.meta.url);

  pi.on("session_start", async () => write({ kind: "guard_start", hidden_variables: Object.keys(process.env).filter(isSecretName) }));

  const bash = createBashTool(process.cwd(), { spawnHook: ({ command, cwd, env }) => ({ command, cwd, env: scrubEnv(env) }) });
  pi.registerTool({ ...bash, execute: (...args: any[]) => (bash.execute as any)(...args) } as any);

  pi.on("tool_call", async (event) => {
    const reason = blockedReason(event.toolName, event.input as any);
    if (!reason) return undefined;
    write({ kind: "blocked", tool: event.toolName, reason });
    return { block: true, reason: `Blocked by the key guard: ${reason}. Continue without it.` };
  });

  pi.on("tool_result", async (event) => {
    const found = new Set<string>();
    const walk = (v: any): any => typeof v === "string" ? redact(v, secrets, found)
      : Array.isArray(v) ? v.map(walk)
      : v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
    const content = (event.content as any[]).map((c) => (c.type === "text" ? { ...c, text: walk(c.text) } : c));
    const details = walk(event.details);
    if (!found.size) return undefined;
    write({ kind: "redacted", tool: event.toolName, what: [...found] });
    return { content, details } as any;
  });
}
