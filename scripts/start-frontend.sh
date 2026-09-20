#!/usr/bin/env bash
# ========== Start the frontend (developer port) ==========
# Serves the static files on .env's FRONTEND_PORT, in the foreground.
# Does not check the environment, dependencies or configuration, and starts nothing else.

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
  echo "找不到 Node.js，无法启动前端服务"
  exit 1
fi

if [ ! -f "$ROOT/.env" ]; then
  echo "缺少 .env，无法确定端口"
  exit 1
fi

echo "== 启动前端服务（开发者端口）=="
exec "$NODE_BIN" "$ROOT/scripts/serve.mjs"
