#!/usr/bin/env bash
# ========== Dependency check ==========
# The project deliberately pulls in no third-party runtime dependency: the core, engine and
# interface layers are plain ES modules, and the tests use the Node.js built-in test runner.
# This script verifies that, so a dependency cannot quietly come back.
# Does not check the environment or configuration, and starts no service.

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

FAIL=0

echo "== 依赖检查 =="

if [ -f "$ROOT/package.json" ]; then
  deps="$(node -e '
    const pkg = require("./package.json");
    const list = Object.keys(pkg.dependencies ?? {}).concat(Object.keys(pkg.devDependencies ?? {}));
    process.stdout.write(list.join(" "));
  ' 2>/dev/null)"
  if [ -n "$deps" ]; then
    echo "package.json 声明了第三方依赖：$deps"
    FAIL=1
  else
    echo "package.json 没有声明任何第三方依赖"
  fi
else
  echo "缺少 package.json"
  FAIL=1
fi

if [ -d "$ROOT/node_modules" ]; then
  echo "提示：存在 node_modules 目录，本项目并不需要它"
fi

# The core layer must keep running in both a browser and Node: no Node-only module may be imported.
node_only_usage="$(grep -rlE "from '(node:|fs|path|url|os|child_process)'" "$ROOT/src/core" "$ROOT/src/game" 2>/dev/null || true)"
if [ -n "$node_only_usage" ]; then
  echo "核心层或引擎层引用了 Node 专用模块："
  echo "$node_only_usage"
  FAIL=1
else
  echo "核心层与引擎层只使用标准 ECMAScript 能力"
fi

# No file under src may use CommonJS syntax
cjs_usage="$(grep -rlE "require\(|module\.exports" "$ROOT/src" 2>/dev/null || true)"
if [ -n "$cjs_usage" ]; then
  echo "源码中出现了 CommonJS 写法："
  echo "$cjs_usage"
  FAIL=1
else
  echo "源码全部使用 ES Module"
fi

if [ "$FAIL" -ne 0 ]; then
  echo "依赖检查未通过"
  exit 1
fi

# The browser mechanical test needs a Chromium core. The standalone headless shell is installed by
# scripts/install-headless-browser.sh; without it the code and the tests still work and only the
# browser check is unavailable, so it is reported as a notice rather than a failure.
SHELL_BINARY="$(find "$HOME/.workbuddy/tools/chrome-headless-shell" -maxdepth 2 -name 'chrome-headless-shell' -type f 2>/dev/null | head -1)"
if [ -n "$SHELL_BINARY" ]; then
  echo "独立无头浏览器已安装：$SHELL_BINARY"
else
  echo "提示：未安装独立无头浏览器，浏览器机械测试不可用；运行 scripts/install-headless-browser.sh 安装"
fi

echo "依赖检查通过"
