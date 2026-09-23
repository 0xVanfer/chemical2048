#!/usr/bin/env bash
# ========== Leaderboard database migrations ==========
# Applies the SQL under worker/migrations/ to the D1 database the leaderboard uses.
# The database name is read out of wrangler.jsonc rather than written here, so the deployment
# configuration stays the only place that says which database the service is bound to.
#
# Usage: bash scripts/d1-migrate.sh [--local]
#   --local   apply to the local development database instead of the deployed one
#
# This script only migrates. It does not create the database (that needs the account, and the id it
# returns has to be filled into wrangler.jsonc by hand) and it does not deploy anything.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

TARGET="--remote"
if [ "${1:-}" = "--local" ]; then
  TARGET="--local"
fi

if [ ! -f "$ROOT/.env" ]; then
  echo "缺少 .env，请复制 .env.example 后按需修改"
  exit 1
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "缺少 npx（随 Node.js 一起安装），无法拉取 wrangler"
  exit 1
fi

if [ ! -f "$ROOT/wrangler.jsonc" ]; then
  echo "缺少 wrangler.jsonc，无法确定数据库名"
  exit 1
fi

if [ ! -d "$ROOT/worker/migrations" ]; then
  echo "缺少 worker/migrations，没有可应用的迁移"
  exit 1
fi

# Reads only the keys it needs rather than sourcing the file, so nothing in it is executed.
env_value() {
  local key="$1" line
  line="$(grep -E "^[[:space:]]*${key}[[:space:]]*=" "$ROOT/.env" 2>/dev/null | tail -n 1 || true)"
  printf '%s' "${line#*=}"
}

WRANGLER_PACKAGE="$(env_value CLOUDFLARE_WRANGLER)"
if [ -z "$WRANGLER_PACKAGE" ]; then
  echo ".env 缺少 CLOUDFLARE_WRANGLER，无法确定 wrangler 版本"
  exit 1
fi

DATABASE_NAME="$(grep -o '"database_name"[[:space:]]*:[[:space:]]*"[^"]*"' "$ROOT/wrangler.jsonc" \
  | head -n 1 | sed -E 's/.*"([^"]*)"$/\1/')"
if [ -z "$DATABASE_NAME" ]; then
  echo "wrangler.jsonc 里没有 d1_databases 的 database_name，无法确定要迁移哪个数据库"
  exit 1
fi

# Leaving the credentials empty is a valid state: no default value is filled in, the call simply
# uses wrangler's own login state. The project forbids hardcoding .env values in code.
ACCOUNT_ID="$(env_value CLOUDFLARE_ACCOUNT_ID)"
API_TOKEN="$(env_value CLOUDFLARE_API_TOKEN)"
if [ -n "$ACCOUNT_ID" ]; then
  export CLOUDFLARE_ACCOUNT_ID="$ACCOUNT_ID"
fi
if [ -n "$API_TOKEN" ]; then
  export CLOUDFLARE_API_TOKEN="$API_TOKEN"
fi
if [ -z "$ACCOUNT_ID" ] || [ -z "$API_TOKEN" ]; then
  echo "提示：.env 未提供完整凭据，将使用 wrangler 已登录的账号"
fi

echo "应用排行榜数据库迁移：$DATABASE_NAME（$TARGET）"
echo

npx --yes "$WRANGLER_PACKAGE" d1 migrations apply "$DATABASE_NAME" "$TARGET"
STATUS=$?

if [ "$STATUS" -ne 0 ]; then
  echo
  echo "迁移失败，退出码 $STATUS"
  exit "$STATUS"
fi

echo
echo "迁移完成。数据库结构见 worker/migrations/，每一条改动新增一个迁移文件。"
