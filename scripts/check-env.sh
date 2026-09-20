#!/usr/bin/env bash
# ========== Environment check ==========
# Checks only that the environment this project needs is in place: Node.js version, directory
# structure, required files. Does not check dependencies or configuration, and starts no service.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

MANAGED_NODE="$HOME/.workbuddy/binaries/node/versions/22.22.2-3/bin/node"
REQUIRED_MAJOR=20
FAIL=0

echo "== 环境检查 =="
echo "项目根目录：$ROOT"

# ---- Node.js ----
pick_node() {
  if [ -x "$MANAGED_NODE" ]; then
    ver="$("$MANAGED_NODE" -p 'process.versions.node' 2>/dev/null)"
    major="${ver%%.*}"
    if [ -n "$major" ] && [ "$major" -ge "$REQUIRED_MAJOR" ]; then
      echo "$MANAGED_NODE"
      return 0
    fi
  fi
  if command -v node >/dev/null 2>&1; then
    ver="$(node -p 'process.versions.node' 2>/dev/null)"
    major="${ver%%.*}"
    if [ -n "$major" ] && [ "$major" -ge "$REQUIRED_MAJOR" ]; then
      echo "node"
      return 0
    fi
  fi
  return 1
}

NODE_BIN="$(pick_node || true)"
if [ -n "${NODE_BIN}" ]; then
  NODE_VERSION="$("${NODE_BIN}" -p 'process.versions.node')"
  echo "Node.js：${NODE_VERSION}（${NODE_BIN}）"
else
  echo "缺少可用的 Node.js（需要 >= ${REQUIRED_MAJOR}）"
  FAIL=1
fi

# ---- Directories and required files ----
for dir in src/core src/game src/ui tests scripts; do
  if [ -d "$ROOT/$dir" ]; then
    echo "目录存在：$dir"
  else
    echo "缺少目录：$dir"
    FAIL=1
  fi
done

for file in index.html 404.html package.json .env.example wrangler.jsonc .assetsignore; do
  if [ -f "$ROOT/$file" ]; then
    echo "文件存在：$file"
  else
    echo "缺少文件：$file"
    FAIL=1
  fi
done

# ---- Port occupancy notice (advisory only, never a failure) ----
# The ports come from .env, not from the shell environment: nothing exports them on the normal
# run.sh path, so reading "${FRONTEND_PORT:-}" here would make this whole notice unreachable.
if command -v lsof >/dev/null 2>&1 && [ -f "$ROOT/.env" ]; then
  # Reads only the keys it needs rather than sourcing the file, so nothing in it is executed.
  env_value() {
    local key="$1" line
    line="$(grep -E "^[[:space:]]*${key}[[:space:]]*=" "$ROOT/.env" 2>/dev/null | tail -n 1 || true)"
    printf '%s' "${line#*=}"
  }
  for key in FRONTEND_PORT FRONTEND_PORT_AI; do
    port="$(env_value "$key")"
    if [ -n "$port" ] && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "提示：端口 ${port}（${key}）已被占用，启动前请先释放"
    fi
  done
fi

if [ "$FAIL" -ne 0 ]; then
  echo "环境检查未通过"
  exit 1
fi
echo "环境检查通过"
