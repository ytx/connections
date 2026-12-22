#!/usr/bin/env bash
# api、web、tools/deploy のテストを順に実行する。存在するものだけ。どれかが失敗したら 0 以外で終わる
set -euo pipefail
cd "$(dirname "$0")/.."

status=0

[ -f .env.dev ] || cp .env.dev.example .env.dev

if [ -f api/composer.json ]; then
  echo "== api =="
  docker compose --env-file .env.dev up -d --build --wait
  docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit' || status=1
fi

if [ -f web/package.json ]; then
  echo "== web =="
  pnpm --dir web exec vitest run || status=1
  pnpm --dir web exec tsc -b || status=1
fi

if [ -f tools/deploy/package.json ]; then
  echo "== tools/deploy =="
  pnpm --dir tools/deploy test || status=1
fi

if [ -f scripts/build-dist.sh ] && [ -f scripts/smoke.sh ]; then
  echo "== dist =="
  source .env.dev
  dc="docker compose --env-file .env.dev --profile dist"
  {
    scripts/build-dist.sh \
      && $dc up -d --build dist \
      && $dc restart dist \
      && $dc up -d --wait dist \
      && curl -sS -f -X POST -H 'X-Deploy-Token: dev-token' "http://localhost:${DIST_PORT}/api/_ops/migrate" > /dev/null \
      && scripts/smoke.sh "http://localhost:${DIST_PORT}" dev-token
  } || status=1
fi

exit $status
