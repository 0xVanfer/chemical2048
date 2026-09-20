#!/usr/bin/env bash
# ========== Stop the frontend ==========
# Stops the service on the AI port by default; an argument names another key in the port config file.
# Usage: scripts/stop-frontend.sh [FRONTEND_PORT|FRONTEND_PORT_AI]

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

KEY="${1:-FRONTEND_PORT_AI}"

if [ ! -f "$ROOT/.env" ]; then
  echo "缺少 .env，无法确定端口"
  exit 1
fi

# shellcheck disable=SC1091
. "$ROOT/.env"

PORT="$(eval "printf '%s' \"\${$KEY:-}\"")"
if [ -z "$PORT" ]; then
  echo "没有在 .env 中找到 $KEY"
  exit 1
fi

if ! command -v lsof >/dev/null 2>&1; then
  echo "系统没有 lsof，无法按端口停止服务"
  exit 1
fi

PIDS="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
if [ -z "$PIDS" ]; then
  echo "端口 ${PORT}（${KEY}）上没有正在监听的服务"
  exit 0
fi

echo "停止端口 $PORT 上的服务：$PIDS"
# shellcheck disable=SC2086
kill $PIDS
sleep 1
REMAIN="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
if [ -n "$REMAIN" ]; then
  echo "仍有进程未退出，强制结束：$REMAIN"
  # shellcheck disable=SC2086
  kill -9 $REMAIN
fi
echo "已停止"
