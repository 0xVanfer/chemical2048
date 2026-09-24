#!/usr/bin/env bash
# ========== Asset version strings ==========
# Rewrites the ?v= query string of every local module reference to the digest of the content it
# points at, so that a reference can never fall behind the file it cites the way a hand written date
# can. This is what keeps a published replica from pairing a new entry point with an old module.
#
#   bash scripts/version-assets.sh           # rewrite the references in place
#   bash scripts/version-assets.sh --check   # report what a rewrite would change, write nothing
#
# Run it after editing any file under src/ and before publishing. The unit tests check the same plan,
# so a forgotten run fails the test suite rather than the published site.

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
  echo "找不到 Node.js，无法计算资源版本串"
  exit 1
fi

"$NODE_BIN" "$ROOT/scripts/version-assets.mjs" "$@"
