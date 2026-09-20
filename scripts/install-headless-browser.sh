#!/usr/bin/env bash
# ========== 安装独立无头浏览器 ==========
# 浏览器机械测试需要一个 Chromium 内核。为了不触碰开发者的桌面版 Chrome（它启动时会自行
# 写入 ~/Library 下的更新组件与 RLZ 记录，macOS 还会把 app 包克隆到用户临时目录做签名校验），
# 这里安装 Chrome for Testing 的独立 headless shell：无窗口、无更新组件、只读自身目录。
# 安装位置固定在工具目录下，不在项目内，也不参与版本控制。
# 重复执行是安全的：已经安装过就直接返回。
# 用法：scripts/install-headless-browser.sh

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

SHELL_DIR="$HOME/.workbuddy/tools/chrome-headless-shell"
CHANNEL_URL="https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json"

echo "== 安装独立无头浏览器 =="

# 已经装好就直接复用，避免每次都重新下载近百兆的包。
if find "$SHELL_DIR" -maxdepth 2 -name 'chrome-headless-shell' -type f 2>/dev/null | grep -q .; then
  echo "已安装：$(find "$SHELL_DIR" -maxdepth 2 -name 'chrome-headless-shell' -type f | head -1)"
  exit 0
fi

case "$(uname -m)" in
  arm64) PLATFORM="mac-arm64" ;;
  x86_64) PLATFORM="mac-x64" ;;
  *)
    echo "暂不支持当前架构：$(uname -m)"
    exit 1
    ;;
esac

if [ "$(uname -s)" != "Darwin" ]; then
  echo "暂只支持 macOS，当前系统：$(uname -s)"
  exit 1
fi

echo "查询最新稳定版本……"
VERSION_JSON="$(curl -sS --fail "$CHANNEL_URL")" || {
  echo "无法获取 Chrome for Testing 版本清单，请检查网络"
  exit 1
}

URL="$(printf '%s' "$VERSION_JSON" | node -e '
  let raw = "";
  process.stdin.on("data", (chunk) => { raw += chunk; });
  process.stdin.on("end", () => {
    const platform = process.argv[1];
    const stable = JSON.parse(raw).channels.Stable;
    const entry = (stable.downloads["chrome-headless-shell"] ?? [])
      .find((item) => item.platform === platform);
    if (!entry) process.exit(1);
    process.stdout.write(entry.url);
  });
' "$PLATFORM")" || {
  echo "版本清单里没有 $PLATFORM 对应的 headless shell"
  exit 1
}

echo "下载：$URL"
mkdir -p "$SHELL_DIR" || exit 1
cd "$SHELL_DIR" || exit 1
curl -sSL --fail -o shell.zip "$URL" || {
  echo "下载失败"
  exit 1
}

echo "解压……"
unzip -oq shell.zip || {
  echo "解压失败"
  rm -f shell.zip
  exit 1
}
rm -f shell.zip

BINARY="$(find "$SHELL_DIR" -maxdepth 2 -name 'chrome-headless-shell' -type f | head -1)"
if [ -z "$BINARY" ]; then
  echo "解压后没有找到 chrome-headless-shell"
  exit 1
fi

chmod +x "$BINARY"
echo "安装完成：$BINARY"
echo "浏览器机械测试会自动使用它；也可用 CHO2048_HEADLESS_SHELL 指定其他可执行文件。"
