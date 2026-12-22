#!/usr/bin/env bash
# api、web、tools/deploy のテストを順に実行する。存在するものだけ。どれかが失敗したら 0 以外で終わる
set -euo pipefail
cd "$(dirname "$0")/.."

status=0

if [ -f api/composer.json ]; then
  echo "== api =="
  docker compose --env-file .env.dev run --rm api sh -c 'cd /var/www/html/_private && vendor/bin/phpunit' || status=1
fi

if [ -f web/package.json ]; then
  echo "== web =="
  pnpm --dir web test || status=1
fi

if [ -f tools/deploy/package.json ]; then
  echo "== tools/deploy =="
  pnpm --dir tools/deploy test || status=1
fi

exit $status
