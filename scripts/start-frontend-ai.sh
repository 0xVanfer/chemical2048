#!/usr/bin/env bash
# ========== 启动前端服务（AI 专用端口） ==========
# 与开发者端口使用同一份静态服务实现，但端口取自 .env 的 FRONTEND_PORT_AI，
# 满足“AI 任务不得占用开发者端口”的约束。
# 不检查环境、不检查依赖、不检查配置，也不启动其他服务。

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

echo "== 启动前端服务（AI 专用端口）=="
exec "$NODE_BIN" "$ROOT/scripts/serve.mjs" --ai
