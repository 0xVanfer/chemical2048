#!/usr/bin/env bash
# ========== Install a standalone headless browser ==========
# The browser mechanical test needs a Chromium core. To avoid touching the developer's desktop
# Chrome — it writes its own updater components and RLZ records under ~/Library when it starts,
# and macOS also clones the app bundle into a temporary directory for signature validation —
# this installs Chrome for Testing's standalone headless shell: no window, no updater component,
# and it reads only its own directory. The install location is fixed inside the tool directory,
# outside the project, and stays out of version control.
# Re-running is safe: an existing install is reused.
# Usage: scripts/install-headless-browser.sh

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

SHELL_DIR="$HOME/.workbuddy/tools/chrome-headless-shell"
CHANNEL_URL="https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json"

echo "== 安装独立无头浏览器 =="

# Reuse an existing install instead of downloading the ~100 MB archive again.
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
# Force HTTP/1.1 and retry: the archive is ~95 MB, and over HTTP/2 that host intermittently drops the
# connection mid-transfer with "Error in the HTTP2 framing layer", which would fail the install.
# Small ranged requests succeed, so the fault only shows up on the full download.
curl -sSL --fail --http1.1 --retry 5 --retry-delay 2 --retry-all-errors -o shell.zip "$URL" || {
  echo "下载失败"
  rm -f shell.zip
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
