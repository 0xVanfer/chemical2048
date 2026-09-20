#!/usr/bin/env bash
# ========== 已发布站点检查 ==========
# 校验线上站点是否与当前工作区一致，并逐层核对模块图能否被浏览器正常加载。
# 需要传入已发布站点的根地址，例如 https://example.app.workbuddy.host/
# 不检查环境、不检查依赖、不启动任何服务。
# 用法：scripts/check-published.sh <站点根地址>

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
  echo "找不到 Node.js，无法运行已发布站点检查"
  exit 1
fi

if [ $# -lt 1 ]; then
  echo "用法：scripts/check-published.sh <站点根地址>"
  exit 1
fi

"$NODE_BIN" "$ROOT/scripts/check-published.mjs" "$1"
