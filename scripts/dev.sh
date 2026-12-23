#!/usr/bin/env bash
# 手元の開発環境を起動する
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env.dev ] || cp .env.dev.example .env.dev

docker compose --env-file .env.dev up -d --wait

if [ -d web ]; then
  pnpm --dir web dev
fi
