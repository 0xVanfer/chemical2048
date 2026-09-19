#!/usr/bin/env bash
# ========== 配置检查 ==========
# 只检查 .env 与 .env.example 的内容是否完整一致，以及端口取值是否合法。
# 不检查环境、不检查依赖、不启动任何服务。

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

FAIL=0

echo "== 配置检查 =="

if [ ! -f "$ROOT/.env" ]; then
  echo "缺少 .env，请复制 .env.example 后按需修改"
  exit 1
fi

if [ ! -f "$ROOT/.env.example" ]; then
  echo ".env.example 缺失，规范要求两者格式完全一致"
  exit 1
fi

# 注释与格式必须完全一致，因此直接比较两份文件中除取值以外的结构。
strip_values() {
  sed -E 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1/' "$1" | sed -E 's/[[:space:]]+$//' | sed -E '/^$/d'
}

if diff <(strip_values "$ROOT/.env") <(strip_values "$ROOT/.env.example") >/dev/null; then
  echo "键顺序与注释结构一致"
else
  echo ".env 与 .env.example 的键不一致："
  diff <(strip_values "$ROOT/.env") <(strip_values "$ROOT/.env.example") || true
  FAIL=1
fi

if diff <(grep -E '^#' "$ROOT/.env") <(grep -E '^#' "$ROOT/.env.example") >/dev/null; then
  echo "注释内容一致"
else
  echo ".env 与 .env.example 的注释不一致"
  FAIL=1
fi

# 端口取值合法性
while IFS= read -r line; do
  case "$line" in
    \#*|"") continue ;;
  esac
  key="${line%%=*}"
  value="${line#*=}"
  case "$key" in
    *_PORT|*_PORT_AI)
      if [ -z "$value" ] || ! printf '%s' "$value" | grep -Eq '^[0-9]+$'; then
        echo "端口配置不合法：$key=$value"
        FAIL=1
      elif [ "$value" -lt 1024 ] || [ "$value" -gt 65535 ]; then
        echo "端口超出常用范围（1024-65535）：$key=$value"
        FAIL=1
      else
        echo "端口配置：$key=$value"
      fi
      ;;
  esac
done < "$ROOT/.env"

# 开发端口与 AI 端口不得相同
if [ -f "$ROOT/.env" ]; then
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  if [ -n "${FRONTEND_PORT:-}" ] && [ "${FRONTEND_PORT}" = "${FRONTEND_PORT_AI:-}" ]; then
    echo "开发端口与 AI 端口不能相同：FRONTEND_PORT=$FRONTEND_PORT"
    FAIL=1
  fi
fi

if [ "$FAIL" -ne 0 ]; then
  echo "配置检查未通过"
  exit 1
fi
echo "配置检查通过"
