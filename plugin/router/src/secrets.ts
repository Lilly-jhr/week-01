/** Pure helpers for the key guard (../guard.ts). Unit-tested; no Pi imports. */

const NAME = /(^|_)(API_?KEY|KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)($|_)/i;
/** Is this environment variable likely to hold a secret? */
export const isSecretName = (name: string) => NAME.test(name);

/** The environment a shell command may see: everything except the secrets. */
export function scrubEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !isSecretName(k)));
}

export interface Secret { name: string; value: string }
/** Secret values to look for, longest first. Short values are skipped: replacing "true" everywhere would break code. */
export function secretsFrom(env: Record<string, string | undefined>): Secret[] {
  const out: Secret[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (!value || value.length < 12 || !isSecretName(name)) continue;
    out.push({ name, value }, { name, value: Buffer.from(value).toString("base64").replace(/=+$/, "").slice(0, -1) });
  }
  return out.sort((a, b) => b.value.length - a.value.length);
}

/** Formats of real keys. Kept narrow, so that dummy keys in test files ("sk-test-key-123") stay as they are. */
const SHAPES: [string, RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ["Google key", /\bAIza[0-9A-Za-z_-]{35}/g],
  ["Google key", /\bAQ\.[A-Za-z0-9_-]{35,}/g],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}/g],
  ["AWS key id", /\bAKIA[0-9A-Z]{16}\b/g],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{40,}/g],
];

/** Replace secrets in `text`. Names of what was found are added to `found`. */
export function redact(text: string, secrets: Secret[], found: Set<string> = new Set()): string {
  for (const s of secrets) if (text.includes(s.value)) { found.add(s.name); text = text.split(s.value).join(`[REDACTED ${s.name}]`); }
  for (const [what, re] of SHAPES) text = text.replace(re, () => { found.add(what); return `[REDACTED ${what}]`; });
  return text;
}

const SECRET_PATHS: [string, RegExp][] = [
  ["a .env file", /(^|[\s/'"=<])\.env(\.(local|production|prod|development|dev|staging))?(?=$|[\s'";|&)>])/],
  ["a process's environment", /\/proc\/[^\s/]+\/environ/],
  ["a private key file", /(^|\/)\.ssh\/|(^|[\s/])id_(rsa|ed25519|ecdsa)(?=$|[\s'";|&)])/],
  ["a credentials file", /(^|[\s/])\.(aws\/credentials|netrc|git-credentials)(?=$|[\s'";|&)])|\.pi\/agent\/auth\.json/],
];
/** Why a tool call must not run, or null. Looks only at paths and shell commands, never at file content. */
export function blockedReason(tool: string, input: { path?: unknown; command?: unknown } = {}): string | null {
  const target = tool === "bash" ? input.command : input.path;
  if (typeof target !== "string") return null;
  for (const [what, re] of SECRET_PATHS) if (re.test(target)) return `it names ${what}`;
  return null;
}
