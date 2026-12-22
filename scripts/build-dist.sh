#!/usr/bin/env bash
# dist/ を作り直す。中身は共用サーバ上のフォルダと同じ形（config.php、.connections-app、_private/var は含めない）
# api/vendor（開発用）は書き換えない。本番用のライブラリは一時的な場所で作る
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"

echo "== web =="
pnpm --dir web install --frozen-lockfile
pnpm --dir web build

rm -rf dist
mkdir -p dist/api dist/_private

# 画面（web/public/.htaccess もビルドで web/dist に入っている）
cp -R web/dist/. dist/

# API
cp api/public/index.php api/public/.htaccess dist/api/
cp api/private.htaccess dist/_private/.htaccess
cp -R api/src dist/_private/src
cp -R api/migrations dist/_private/migrations
find dist -name '.gitkeep' -delete

# 本番用のライブラリ（Docker の中の Composer。所有者は自分のまま）
echo "== composer install --no-dev =="
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp api/composer.json api/composer.lock "$work/"
cp -R api/src "$work/src"
docker compose --env-file .env.dev --profile dist run --rm --no-deps -T \
  --user "$(id -u):$(id -g)" -e COMPOSER_HOME=/tmp/composer \
  -v "$work:/work" -w /work --entrypoint composer api \
  install --no-dev --optimize-autoloader --no-interaction
cp -R "$work/vendor" dist/_private/vendor

echo "dist/ を作りました"
