#!/usr/bin/env bash
# dist/ を作り直す。中身は共用サーバ上のフォルダと同じ形（config.php、.connections-app、_private/var は含めない）
# api/vendor（開発用）は書き換えない。本番用のライブラリは一時的な場所で作る
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"

# 一時フォルダに組み立て、最後まで終わってから dist/ に置き換える。失敗したら dist/ も残さない
tmp=""
cleanup() {
  status=$?
  [ -z "$tmp" ] || rm -rf "$tmp"
  if [ "$status" -ne 0 ]; then
    rm -rf "$root/dist"
    echo "失敗したので dist/ を残しません" >&2
  fi
}
trap cleanup EXIT
rm -rf "$root/dist"
tmp="$(mktemp -d "$root/dist.tmp.XXXXXX")"

echo "== web =="
pnpm --dir web install --frozen-lockfile
pnpm --dir web build

mkdir -p "$tmp/api" "$tmp/_private"

# 画面（web/public/.htaccess もビルドで web/dist に入っている）
cp -R web/dist/. "$tmp/"

# API
cp api/public/index.php api/public/.htaccess "$tmp/api/"
cp api/private.htaccess "$tmp/_private/.htaccess"
cp -R api/src "$tmp/_private/src"
cp -R api/migrations "$tmp/_private/migrations"
find "$tmp" -name '.gitkeep' -delete

# 本番用のライブラリ（Docker の中の Composer。所有者は自分のまま）
echo "== composer install --no-dev =="
work="$tmp/.composer-work"
mkdir "$work"
cp api/composer.json api/composer.lock "$work/"
cp -R api/src "$work/src"
docker compose --env-file .env.dev --profile dist run --rm --no-deps -T \
  --user "$(id -u):$(id -g)" -e COMPOSER_HOME=/tmp/composer \
  -v "$work:/work" -w /work --entrypoint composer api \
  install --no-dev --optimize-autoloader --no-interaction
cp -R "$work/vendor" "$tmp/_private/vendor"
rm -rf "$work"

# 置き換えの前に、要るものが揃っているか確かめる
for f in index.html .htaccess sw.js manifest.webmanifest api/index.php api/.htaccess _private/.htaccess \
         _private/vendor/autoload.php _private/src/Kernel.php; do
  [ -f "$tmp/$f" ] || { echo "足りないファイル: $f" >&2; exit 1; }
done
ls "$tmp"/_private/migrations/*.sql > /dev/null 2>&1 || { echo "migrations に .sql がありません" >&2; exit 1; }
# 手元だけの設定（api/config.dev.php と、e2e の管理者の印 /e2e-admins）が、どのファイルにも入っていないこと
if grep -rlF -e 'config.dev.php' -e 'e2e-admins' "$tmp" > /dev/null 2>&1; then
  echo "本番のビルドに、手元だけの設定が含まれています" >&2
  exit 1
fi

chmod -R a+rX "$tmp"
mv "$tmp" "$root/dist"
echo "dist/ を作りました"
