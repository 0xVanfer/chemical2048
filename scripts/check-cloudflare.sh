#!/usr/bin/env bash
# ========== Cloudflare deployment configuration check ==========
# Checks that the deployment configuration itself is complete and correct: the fields and values of
# wrangler.jsonc, the exclusion range of .assetsignore, that the published files are all present,
# and that the deployment shape really is Workers static assets rather than Pages.
# Does not check the environment or dependencies, goes online nowhere, and performs no deployment.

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
  echo "找不到 Node.js，无法运行 Cloudflare 部署配置检查"
  exit 1
fi

"$NODE_BIN" "$ROOT/scripts/check-cloudflare.mjs"
