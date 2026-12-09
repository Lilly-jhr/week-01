#!/usr/bin/env bash
# Run one observation experiment: Pi 1.8.0 in the sandbox container, with the probe extension loaded.
#
# Usage: experiments/run_probe.sh <exp-dir-name> <model-id> <thinking> '<plan-json>' "<prompt>"
#   e.g. experiments/run_probe.sh E1-warm-switch qwen3.7-flash off \
#          '[{"after":4,"do":"model","to":"modelstudio/deepseek-v4-pro-0813"}]' "Fix the failing tests ..."
#
# - The fixture repo is copied to a fresh scratch workspace each run (the agent edits that copy only).
# - Only DASHSCOPE_API_KEY enters the container. Repo dirs are mounted read-only except the output dir.
# - Optional: experiments/<exp>/settings.json is copied into the agent dir (e.g. compaction thresholds).
# - Output: experiments/<exp>/{probe.jsonl, events.jsonl, sessions/, run.json}
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXP="${1:?exp name}"; MODEL="${2:?model id}"; THINK="${3:?thinking level}"; PLAN="${4:-[]}"; PROMPT="${5:?prompt}"
OUT="$ROOT/experiments/$EXP"; mkdir -p "$OUT/sessions"
WS="$(mktemp -d "${TMPDIR:-/tmp}/probe-ws-XXXXXX")"; cp -r "$ROOT/experiments/fixture/." "$WS/"
KEY="$(grep -E '^DASHSCOPE_API_KEY=' "$ROOT/.env" | cut -d= -f2-)"
[ -n "$KEY" ] || { echo "DASHSCOPE_API_KEY missing in .env" >&2; exit 1; }

printf '{"exp":"%s","model":"%s","thinking":"%s","plan":%s,"started":"%s","pi_image":"localhost/trp-pi:1.8.0"}\n' \
  "$EXP" "$MODEL" "$THINK" "$PLAN" "$(date -u +%FT%TZ)" > "$OUT/run.json"

set +e
podman run --rm --userns=keep-id --user 1000:1000 \
  -e HOME=/tmp -e PI_CODING_AGENT_DIR=/tmp/agent \
  -e DASHSCOPE_API_KEY="$KEY" -e PROBE_LOG=/out/probe.jsonl -e PROBE_PLAN="$PLAN" \
  -v "$WS:/work:z" -v "$ROOT/plugin:/plugin:ro,z" -v "$ROOT/pi-config:/cfg:ro,z" -v "$OUT:/out:z" \
  --entrypoint sh localhost/trp-pi:1.8.0 -c \
  'mkdir -p /tmp/agent && cp /cfg/models.json /tmp/agent/ && { [ -f /out/settings.json ] && cp /out/settings.json /tmp/agent/ || true; } && cd /work && \
   pi --mode json -p --provider modelstudio --model "$0" --thinking "$1" \
      --session-dir /out/sessions -e /plugin/probe/index.ts "$2"' \
  "$MODEL" "$THINK" "$PROMPT" > "$OUT/events.jsonl" 2> "$OUT/stderr.txt"
RC=$?
set -e
echo "{\"exit_code\":$RC,\"finished\":\"$(date -u +%FT%TZ)\",\"workspace\":\"$WS\"}" >> "$OUT/run.json"
echo "exit=$RC  log=$OUT/probe.jsonl  workspace=$WS"
