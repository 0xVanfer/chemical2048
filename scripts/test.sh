#!/usr/bin/env bash
# ========== 测试 ==========
# 运行全部单元测试与全流程机械测试（Node 内置测试运行器）。
# 可选参数：unit | flow，只跑其中一类。
# 不检查环境、不检查依赖、不启动任何服务。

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
  echo "找不到 Node.js，无法运行测试"
  exit 1
fi

SCOPE="${1:-all}"
case "$SCOPE" in
  unit) TARGETS="tests/unit/*.test.js" ;;
  flow) TARGETS="tests/flow/*.test.js" ;;
  all)  TARGETS="tests/unit/*.test.js tests/flow/*.test.js" ;;
  *)
    echo "未知的测试范围：${SCOPE}（可选 unit | flow）"
    exit 1
    ;;
esac

echo "== 测试（${SCOPE}）=="
echo "使用 Node.js：$("$NODE_BIN" -p 'process.versions.node')"

# shellcheck disable=SC2086
"$NODE_BIN" --test $TARGETS
status=$?

if [ "$status" -ne 0 ]; then
  echo "测试未通过"
  exit "$status"
fi
echo "测试通过"
