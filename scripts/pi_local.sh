#!/usr/bin/env bash
# Run Pi 1.8.0 with the router plugin in the sandbox container on a scratch copy of a repo.
# Usage: scripts/pi_local.sh <out-dir> <repo-dir> <provider/model> "<prompt>" [ENV=VAL ...]
#   e.g. scripts/pi_local.sh runs/dev/t1 experiments/fixture modelstudio/qwen3.7-flash "Fix the failing tests" ROUTER_ENGINE=rules
# Only the three provider keys (Model Studio, Meta, Gemini) enter the container. Plugin and policy are mounted read-only.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$(realpath -m "${1:?out dir}")"; SRC="${2:?repo dir}"; MODEL="${3:?provider/model}"; PROMPT="${4:?prompt}"; shift 4
mkdir -p "$OUT"
WS="$(mktemp -d "${TMPDIR:-/tmp}/router-ws-XXXXXX")"; cp -r "$SRC/." "$WS/"
key() { grep -E "^$1=" "$ROOT/.env" | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//'; }
ENVARGS=(); for kv in "$@"; do ENVARGS+=(-e "$kv"); done
set +e
podman run --rm --userns=keep-id --user 1000:1000 \
  -e HOME=/tmp -e PI_CODING_AGENT_DIR=/tmp/agent -e DASHSCOPE_API_KEY="$(key DASHSCOPE_API_KEY)" -e META_API_KEY="$(key META_API_KEY)" -e GEMINI_API_KEY="$(key GEMINI_API_KEY)" -e ROUTER_TRACE_DIR=/out -e PACER_TRACE_DIR=/out -e GUARD_TRACE_DIR=/out -e PACER_LIMITS=/cfg/rate-limits.json -e PACER_RESUME=0 "${ENVARGS[@]}" \
  -v "$WS:/work:z" -v "$ROOT/plugin/router:/opt/router/plugin/router:ro,z" -v "$ROOT/policy:/opt/router/policy:ro,z" \
  -v "$ROOT/pi-config:/cfg:ro,z" -v "$OUT:/out:z" \
  --entrypoint sh localhost/trp-pi:1.8.0 -c \
  'mkdir -p /tmp/agent && cp /cfg/models.json /tmp/agent/ && cd /work && \
   pi --mode json -p --provider "${0%%/*}" --model "${0#*/}" --session-dir /out/sessions \
      -e /opt/router/plugin/router/guard.ts -e /opt/router/plugin/router/pacer.ts -e /opt/router/plugin/router/index.ts "$1"' \
  "$MODEL" "$PROMPT" > "$OUT/events.jsonl" 2> "$OUT/stderr.txt"
RC=$?
set -e
echo "exit=$RC out=$OUT workspace=$WS"
