#!/usr/bin/env bash
# Rerun named tasks of one configuration after an infrastructure failure (RESULTS.md, "Rerun rule").
# Same adapter, model and plugins as scripts/run_config.sh; only the agent time limit is doubled
# (Harbor's 3000 s -> 6000 s), because waiting for a free tier's per-minute limit counts against it.
# Usage: scripts/rerun_tasks.sh A|B|Best <task-id> [<task-id> ...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CFG="${1:?A|B|Best}"; shift
[ "$#" -gt 0 ] || { echo "no task ids" >&2; exit 2; }
set -a; . "$ROOT/.env"; set +a
case "$CFG" in
  A)    MODEL=google/gemini-3.5-flash-lite; EXTRA=() ;;
  B)    MODEL=meta/muse-ember-1.1;          EXTRA=() ;;
  Best) MODEL=meta/muse-ember-1.1;          EXTRA=(--ak router=true --ak engine=rules) ;;
  *) echo "unknown configuration $CFG" >&2; exit 2 ;;
esac
INC=(); for t in "$@"; do INC+=(-i "swe-rebench/$t"); done
echo "rerun config=$CFG model=$MODEL tasks=$*"
cd "$ROOT"
PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}" "$ROOT/.venv/bin/harbor" run \
  -d swe-rebench/swe-rebench-leaderboard -e podman -n 1 -k 1 \
  --agent-setup-timeout-multiplier 3 --agent-timeout-multiplier 2 \
  -a harbor_ext.routed_pi:RoutedPi --ak version=1.8.0 -m "$MODEL" "${EXTRA[@]}" \
  "${INC[@]}" -o "$ROOT/jobs/$CFG" --yes
