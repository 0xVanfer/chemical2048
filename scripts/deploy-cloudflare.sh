#!/usr/bin/env bash
# ========== Deploy to Cloudflare ==========
# Deploys the working tree as a Cloudflare application (Workers static assets).
# What gets uploaded is decided by wrangler.jsonc, what is held back by .assetsignore; both are
# documented in docs/cloudflare.md. This script only deploys — it does not check the environment,
# run tests or start a service. Run scripts/check-cloudflare.sh first to validate the configuration.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

if [ ! -f "$ROOT/.env" ]; then
  echo "缺少 .env，请复制 .env.example 后按需修改"
  exit 1
fi

if ! command -v npx >/dev/null 2>&1; then
  echo "缺少 npx（随 Node.js 一起安装），无法拉取 wrangler"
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

if [ ! -f "$ROOT/wrangler.jsonc" ]; then
  echo "缺少 wrangler.jsonc，无法确定部署内容"
  exit 1
fi

# Refuse to deploy without an exclusion list: the asset directory is the repository root, so
# without it the documents, the tests and the credentials would all be uploaded.
if [ ! -f "$ROOT/.assetsignore" ]; then
  echo "缺少 .assetsignore，拒绝部署：否则项目文档、测试与 .env 都会成为公开内容"
  exit 1
fi

# Leaving the credentials empty is a valid state: no default value is filled in, the call simply
# uses wrangler's own login state. The project forbids hardcoding .env values in code, so these
# are passed through untouched.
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

echo "部署 Cloudflare 应用：$ROOT"
echo "wrangler 包：$WRANGLER_PACKAGE"
echo

npx --yes "$WRANGLER_PACKAGE" deploy
STATUS=$?

if [ "$STATUS" -ne 0 ]; then
  echo
  echo "部署失败，退出码 $STATUS"
  exit "$STATUS"
fi

echo
echo "部署完成。访问地址是 Cloudflare 分配的 workers.dev 子域，或已绑定的自定义域名。"
