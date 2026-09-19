#!/usr/bin/env bash
# ========== 一键运行 ==========
# 依次执行：环境检查 -> 依赖检查 -> 配置检查 -> 启动前端服务。
# 传入 --with-tests 会先跑完整测试；传入 --ai 会使用 AI 专用端口启动。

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
