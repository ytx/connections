#!/usr/bin/env bash
# 手元の開発環境を起動する
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env.dev ] || cp .env.dev.example .env.dev

docker compose --env-file .env.dev up -d --wait

# テーブルを最新にし、汎用の定義を合わせる（デプロイの migrate と同じ処理。何度流しても同じ結果になる）
api_port="$(sed -n 's/^API_PORT=//p' .env.dev)"
if ! migrated="$(curl -sS -f -X POST -H 'X-Deploy-Token: dev-token' "http://localhost:${api_port}/api/_ops/migrate")"; then
  echo "migrate に失敗しました" >&2
  exit 1
fi
echo "migrate: ${migrated}"

if [ -d web ]; then
  pnpm --dir web dev
fi
