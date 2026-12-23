#!/bin/sh
# dist サービスの起動: /dist（読み取り専用）から docroot を作り直して、Apache を前面で起動する
set -eu

if [ ! -f /dist/index.html ]; then
  echo "dist/ が空です。先に scripts/build-dist.sh を実行してください" >&2
  exit 1
fi

# _private/var と _private/config.php（マウント）以外を消す
find /var/www/html -mindepth 1 \
  ! -path /var/www/html/_private \
  ! -path /var/www/html/_private/var -a ! -path '/var/www/html/_private/var/*' \
  ! -path /var/www/html/_private/config.php \
  -delete 2>/dev/null || true
cp -a /dist/. /var/www/html/

exec apache2-foreground
