#!/usr/bin/env bash
# ========== 真实浏览器机械测试 ==========
# 通过 DevTools 协议驱动本机 Chromium 内核浏览器，检查页面渲染、滑动、面板与控制台错误。
# 截图与报告输出到系统临时目录，不进入仓库。
# 需要能够启动本机浏览器；受限沙箱中浏览器无法启动时脚本会明确报错。
# 用法：scripts/browser-check.sh [--port <端口>] [--keep]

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
  echo "找不到 Node.js，无法运行浏览器检查"
  exit 1
fi

if [ ! -f "$ROOT/.env" ]; then
  echo "缺少 .env，无法确定端口"
  exit 1
fi

echo "== 真实浏览器机械测试 =="
"$NODE_BIN" "$ROOT/scripts/browser-check.mjs" "$@"
