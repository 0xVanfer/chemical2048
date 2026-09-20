#!/usr/bin/env bash
# ========== Configuration check ==========
# Checks only that .env and .env.example agree with each other and that the port values are valid.
# Does not check the environment or dependencies, and starts no service.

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

# Comments and formatting must match exactly, so the two files are compared with values stripped.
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

# Port value validation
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

# The developer port and the AI port must differ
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
