#!/usr/bin/env bash
# ========== One-command run ==========
# Runs, in order: environment check -> dependency check -> configuration check -> frontend.
# Pass --with-tests to run the full test suite first; pass --ai to use the AI port.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT" || exit 1

WITH_TESTS=0
AI_MODE=0
for argument in "$@"; do
  case "$argument" in
    --with-tests) WITH_TESTS=1 ;;
    --ai) AI_MODE=1 ;;
    *)
      echo "未知参数：$argument（可用：--with-tests | --ai）"
      exit 1
      ;;
  esac
done

echo "CHO-2048 · (CH2O)x 合成游戏"
echo

bash "$ROOT/scripts/check-env.sh" || exit 1
echo
bash "$ROOT/scripts/check-deps.sh" || exit 1
echo
bash "$ROOT/scripts/check-config.sh" || exit 1
echo

if [ "$WITH_TESTS" -eq 1 ]; then
  bash "$ROOT/scripts/test.sh" all || exit 1
  echo
fi

if [ "$AI_MODE" -eq 1 ]; then
  bash "$ROOT/scripts/start-frontend-ai.sh"
else
  bash "$ROOT/scripts/start-frontend.sh"
fi
