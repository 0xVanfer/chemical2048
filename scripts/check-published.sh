#!/usr/bin/env bash
# ========== Published site check ==========
# Verifies that the live site matches the working tree and that the browser can load the whole
# module graph. Takes the base URL of the published site, for example
# https://example.app.workbuddy.host/
# Does not check the environment or dependencies, and starts no service.
# Usage: scripts/check-published.sh <site base url>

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
