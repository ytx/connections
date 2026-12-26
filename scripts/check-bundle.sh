#!/usr/bin/env bash
# 最初に読み込む JavaScript（web/dist/index.html が読み込む assets/index-*.js）の gzip 後の大きさを、
# web/bundle-budget.json の上限と比べる。超えたら、測った値と上限を出して終了コード 1
set -euo pipefail
cd "$(dirname "$0")/.."

dist=web/dist
[ -f "$dist/index.html" ] || { echo "web/dist/index.html がありません（先に pnpm --dir web build）" >&2; exit 2; }

entry="$(grep -o 'assets/index-[A-Za-z0-9_-]*\.js' "$dist/index.html" | head -n 1 || true)"
[ -n "$entry" ] && [ -f "$dist/$entry" ] || { echo "index.html から入口の JavaScript が見つかりません" >&2; exit 2; }

limit="$(node -e 'const v = JSON.parse(require("fs").readFileSync("web/bundle-budget.json", "utf8")).entryGzipBytes; if (!Number.isInteger(v) || v < 1) process.exit(1); console.log(v)')" \
  || { echo "web/bundle-budget.json の entryGzipBytes が正しくありません" >&2; exit 2; }

size="$(gzip -9 -c "$dist/$entry" | wc -c | tr -d ' ')"

if [ "$size" -gt "$limit" ]; then
  echo "NG 最初に読み込む JavaScript が上限を超えています: ${size} バイト（gzip）> 上限 ${limit} バイト" >&2
  exit 1
fi
echo "OK 最初に読み込む JavaScript: ${size} バイト（gzip）<= 上限 ${limit} バイト"
