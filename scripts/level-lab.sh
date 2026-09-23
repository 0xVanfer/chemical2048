#!/usr/bin/env bash
# ========== Level laboratory ==========
# Runs the finite level search: a scripted player plays candidate levels through the real engine and
# the results are used to score them and to pick the catalogue. Commands:
#   calibrate [rounds]  play the levels that already exist, to check the player against them
#   screen              walk the whole cross product of level parameters
#   select              verify the survivors and pick the catalogue
#   tune                search the player's score weights against a benchmark
#   trace <key|json>    print one round step by step
# Does not check the environment or dependencies, and starts no service.
#
# The laboratory only reads the project: it never writes to the configuration, so `screen` and
# `select` are safe to run at any time. What they write are their own reports under docs/level-lab/.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

MANAGED_NODE="$HOME/.workbuddy/binaries/node/versions/22.22.2-3/bin/node"
if [ -x "$MANAGED_NODE" ]; then
  NODE_BIN="$MANAGED_NODE"
else
  NODE_BIN="$(command -v node)"
fi

if [ -z "$NODE_BIN" ]; then
  echo "找不到 Node.js，无法运行关卡实验室"
  exit 1
fi

COMMAND="${1:-calibrate}"
shift || true

case "$COMMAND" in
  calibrate) "$NODE_BIN" "$ROOT/scripts/level-lab/calibrate.mjs" "$@" ;;
  screen)    "$NODE_BIN" "$ROOT/scripts/level-lab/screen.mjs" "$@" ;;
  select)    "$NODE_BIN" "$ROOT/scripts/level-lab/select.mjs" "$@" ;;
  tune)      "$NODE_BIN" "$ROOT/scripts/level-lab/tune.mjs" "$@" ;;
  trace)     "$NODE_BIN" "$ROOT/scripts/level-lab/trace.mjs" "$@" ;;
  *)
    echo "未知的实验室命令：${COMMAND}（可选 calibrate | screen | select | tune | trace）"
    exit 1
    ;;
esac
