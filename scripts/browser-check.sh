#!/usr/bin/env bash
# ========== Real browser mechanical test ==========
# Drives the local Chromium browser over the DevTools protocol and checks rendering, sliding,
# the panels and console errors. Screenshots and the report go to the system temporary directory,
# never into the repository. Needs to be able to start a local browser; when a restricted sandbox
# prevents that, the script fails with an explicit message.
# Usage: scripts/browser-check.sh [--port <port>] [--keep]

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
