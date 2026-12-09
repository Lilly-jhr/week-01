#!/usr/bin/env bash
# Run pinned Pi inside the sandbox container.
# Usage: container/run-pi.sh <workspace-dir> [pi args...]
# Only OPENROUTER_API_KEY (read from .env) enters the container. The plugin dir is mounted read-only.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WS="$(realpath "${1:?workspace dir}")"; shift
KEY="$(grep -E '^OPENROUTER_API_KEY=' "$ROOT/.env" | cut -d= -f2-)"
[ -n "$KEY" ] || { echo "OPENROUTER_API_KEY missing in $ROOT/.env" >&2; exit 1; }
exec podman run --rm -it \
  --userns=keep-id \
  -e OPENROUTER_API_KEY="$KEY" \
  -v "$WS:/work:z" \
  -v "$ROOT/plugin:/plugin:ro,z" \
  -v "$ROOT/experiments:/experiments:z" \
  localhost/trp-pi:1.8.0 "$@"
