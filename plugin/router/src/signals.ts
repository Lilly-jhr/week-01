/**
 * Signals from the run itself (Requirement 6). Pure state, fed from Pi's tool_result and message_end
 * events. Features carry counts and flags only: no task text, file contents or tool output reaches
 * an engine (R-FLOOR-NO-TEXT-OVERRIDE). Paths are used for one thing only: raising the floor.
 */

const TEST_CMD = /(^|[\s;&|(])(python[\d.]*\s+-m\s+)?(pytest|py\.test|tox|nox|unittest|trial|nosetests)\b|manage\.py\s+test|\b(npm|yarn|pnpm)\s+(run\s+)?test\b|\bgo\s+test\b|\bcargo\s+test\b|\bmake\s+(check|test)\b|\b(jest|vitest|mocha|rspec)\b/;
const FAIL_TEXT = /\b(\d+\s+failed|FAILED|failures=\d+|Traceback \(most recent call last\)|ERROR collecting|errors?=\d+)/;
const PASS_TEXT = /\b\d+\s+passed\b|^OK\b|\bOK \(/m;

export function globToRegex(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") { re += ".*"; i++; if (glob[i + 1] === "/") i++; }
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

export class Signals {
  testFailStreak = 0;
  lastTest: "pass" | "fail" | null = null;
  recentCmdOk: boolean[] = [];        // last N bash results, true = ok
  regionEdits = new Map<string, number>();
  callsSinceProgress = 0;
  callsSinceFailure = 0;
  touchedSensitive: string[] = [];    // paths that matched a floor pattern (kept for the trace)
  filesChanged = 0;
  private floorRes: RegExp[];
  private cmdWindow: number;
  private regionLines: number;

  constructor(floorPatterns: string[], cmdWindow: number, regionLines: number) {
    this.floorRes = floorPatterns.map(globToRegex);
    this.cmdWindow = cmdWindow;
    this.regionLines = regionLines;
  }

  matchesFloor(path: string): boolean {
    const p = "/" + path.replace(/^\.?\/+/, "");
    return this.floorRes.some((r) => r.test(p));
  }

  private touch(path: unknown) {
    if (typeof path !== "string" || !path) return;
    if (this.matchesFloor(path) && !this.touchedSensitive.includes(path)) this.touchedSensitive.push(path);
  }

  /** Feed one tool result. `text` is the tool output, used only for pass/fail patterns. */
  onToolResult(toolName: string, input: Record<string, unknown>, isError: boolean, text: string, firstChangedLine?: number) {
    if (toolName === "read" || toolName === "grep" || toolName === "find" || toolName === "ls") {
      this.touch(input.path ?? input.file_path);
      return;
    }
    if (toolName === "edit" || toolName === "write") {
      const path = String(input.path ?? input.file_path ?? "");
      this.touch(path);
      if (!isError) {
        this.filesChanged++;
        this.callsSinceProgress = 0;
        if (toolName === "edit") {
          const region = Math.floor((firstChangedLine ?? 0) / this.regionLines);
          const key = `${path}#${region}`;
          this.regionEdits.set(key, (this.regionEdits.get(key) ?? 0) + 1);
        }
      }
      return;
    }
    if (toolName === "bash") {
      const cmd = String(input.command ?? "");
      for (const tok of cmd.split(/[\s'"=;|&<>()]+/)) if (tok.includes("/") || tok.includes(".")) this.touch(tok);
      this.recentCmdOk.push(!isError);
      if (this.recentCmdOk.length > this.cmdWindow) this.recentCmdOk.shift();
      const noTests = /\bRan 0 tests\b|\bcollected 0 items\b|\bno tests ran\b|NO TESTS RAN/i.test(text);
      if (TEST_CMD.test(cmd) && !noTests) {
        const failed = isError || (FAIL_TEXT.test(text) && !/\b0 failed\b/.test(text));
        const status: "pass" | "fail" = failed ? "fail" : PASS_TEXT.test(text) || !isError ? "pass" : "fail";
        if (status !== this.lastTest) this.callsSinceProgress = 0; // a new test outcome is progress
        this.lastTest = status;
        this.testFailStreak = status === "fail" ? this.testFailStreak + 1 : 0;
      }
      if (isError) this.callsSinceFailure = 0;
    }
  }

  /** Called once per assistant call. */
  onCall() {
    this.callsSinceProgress++;
    this.callsSinceFailure++;
  }

  cmdFailures(): number { return this.recentCmdOk.filter((ok) => !ok).length; }
  maxRegionEdits(): number { let m = 0; for (const v of this.regionEdits.values()) m = Math.max(m, v); return m; }

  /** After a step up has consumed a signal, reset it so one event escalates once. */
  consume(rule: string) {
    if (rule === "R-STEPUP-TESTFAIL") this.testFailStreak = 0;
    if (rule === "R-STEPUP-CMDFAIL") this.recentCmdOk = [];
    if (rule === "R-STEPUP-REEDIT") this.regionEdits.clear();
    if (rule === "R-STEPUP-STALL") this.callsSinceProgress = 0;
  }
}
