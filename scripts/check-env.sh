#!/usr/bin/env bash
# ========== 环境检查 ==========
# 只检查运行本项目的环境是否齐备：Node.js 版本、目录结构、必需文件。
# 不检查依赖、不检查配置、不启动任何服务。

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

# ---- 目录与必需文件 ----
for dir in src/core src/game src/ui tests scripts; do
  if [ -d "$ROOT/$dir" ]; then
    echo "目录存在：$dir"
  else
    echo "缺少目录：$dir"
    FAIL=1
  fi
done

for file in index.html package.json .env.example; do
  if [ -f "$ROOT/$file" ]; then
    echo "文件存在：$file"
  else
    echo "缺少文件：$file"
    FAIL=1
  fi
done

# ---- 端口占用提示（仅提示，不算失败）----
if command -v lsof >/dev/null 2>&1; then
  for port in "${FRONTEND_PORT:-}" "${FRONTEND_PORT_AI:-}"; do
    if [ -n "$port" ] && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "提示：端口 $port 已被占用，启动前请先释放"
    fi
  done
fi

if [ "$FAIL" -ne 0 ]; then
  echo "环境检查未通过"
  exit 1
fi
echo "环境检查通过"
