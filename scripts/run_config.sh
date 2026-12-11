#!/usr/bin/env bash
# Run one configuration through Harbor 0.28.0 on a list of SWE-rebench task ids.
# Usage: scripts/run_config.sh A|B|Best|Best-judge <ids-file> [jobs-dir] [n-concurrent]
#   ids-file: any text file; every token shaped like owner__repo-123 is taken as a task id (HELDOUT.md works).
# Configurations (pool in pi-config/models.json, Alibaba Model Studio Singapore):
#   A          Pi pinned to the strongest model, deepseek-v4-pro-0813, Pi's default effort, no plugin
#   B          Pi pinned to the cheapest model, qwen3.7-flash, no plugin
#   Best       Pi + router plugin, engine "rules" (our best engine)
#   Best-judge Pi + router plugin, engine "llm-judge" (second engine; not part of RESULTS.md)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CFG="${1:?A|B|Best|Best-judge}"; IDS="${2:?ids file}"; JOBS="${3:-$ROOT/jobs}"; N="${4:-1}"
set -a; . "$ROOT/.env"; set +a
case "$CFG" in
  A)          MODEL=modelstudio/deepseek-v4-pro-0813; EXTRA=() ;;
  B)          MODEL=modelstudio/qwen3.7-flash;        EXTRA=() ;;
  Best)       MODEL=modelstudio/qwen3.7-flash;        EXTRA=(--ak router=true --ak engine=rules) ;;
  Best-judge) MODEL=modelstudio/qwen3.7-flash;        EXTRA=(--ak router=true --ak engine=llm-judge) ;;
  *) echo "unknown configuration $CFG" >&2; exit 2 ;;
esac
mapfile -t TASKS < <(grep -oE '[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[0-9]+(_[a-z]+)?' "$IDS" | awk '!seen[$0]++')
[ "${#TASKS[@]}" -gt 0 ] || { echo "no task ids in $IDS" >&2; exit 2; }
INC=(); for t in "${TASKS[@]}"; do INC+=(-i "swe-rebench/$t"); done
echo "config=$CFG model=$MODEL tasks=${#TASKS[@]} jobs=$JOBS"
cd "$ROOT"
PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}" "$ROOT/.venv/bin/harbor" run \
  -d swe-rebench/swe-rebench-leaderboard -e podman -n "$N" -k 1 --agent-setup-timeout-multiplier 3 \
  -a harbor_ext.routed_pi:RoutedPi --ak version=1.8.0 -m "$MODEL" "${EXTRA[@]}" \
  "${INC[@]}" -o "$JOBS/$CFG" --yes
