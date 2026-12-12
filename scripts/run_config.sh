#!/usr/bin/env bash
# Run one configuration through Harbor 0.28.0 on a list of SWE-rebench task ids.
# Usage: scripts/run_config.sh A|B|Best|Best-judge <ids-file> [jobs-dir] [n-concurrent]
#   ids-file: any text file; every token shaped like owner__repo-123 is taken as a task id (HELDOUT.md works).
# Configurations (pool in policy/policy.yaml v1.1.0; Meta Model API + Google AI Studio free tiers):
#   A          Pi pinned to the strongest model, google/gemini-3.5-flash-lite, Pi's default effort, no router
#   B          Pi pinned to the cheapest model, meta/muse-ember-1.1, no router
#   (every configuration loads plugin/router/pacer.ts, which keeps Pi inside free-tier per-minute limits)
#   Best       Pi + router plugin, engine "rules" (our best engine)
#   Best-judge Pi + router plugin, engine "llm-judge" (second engine; not part of RESULTS.md)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CFG="${1:?A|B|Best|Best-judge}"; IDS="${2:?ids file}"; JOBS="${3:-$ROOT/jobs}"; N="${4:-1}"
set -a; . "$ROOT/.env"; set +a
case "$CFG" in
  A)          MODEL=google/gemini-3.5-flash-lite; EXTRA=() ;;
  B)          MODEL=meta/muse-ember-1.1;      EXTRA=() ;;
  Best)       MODEL=meta/muse-ember-1.1;      EXTRA=(--ak router=true --ak engine=rules) ;;
  Best-judge) MODEL=meta/muse-ember-1.1;      EXTRA=(--ak router=true --ak engine=llm-judge) ;;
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
