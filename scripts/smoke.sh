#!/usr/bin/env bash
# 外から動作を確かめる: scripts/smoke.sh <ベース URL> [合言葉]
# 利用者は作らない（POST /api/account を呼ばない）。作る確認は、画面の通しの確認（e2e）が行う
# 合言葉は、環境変数 SMOKE_TOKEN でも渡せる（コマンドの引数は ps で見えるので、こちらを勧める）
# 出力にベース URL と合言葉を含めない。curl の引数にも合言葉を載せない。全部の確認を実行してから、NG があれば 1 で終わる
set -uo pipefail

base="${1:-}"
token="${2:-${SMOKE_TOKEN:-}}"
if [ -z "$base" ]; then
  echo "使い方: $0 <ベース URL> [合言葉]" >&2
  exit 2
fi
base="${base%/}"

failed=0
tmp="$(mktemp)"
hdr="$(mktemp)"   # 合言葉のヘッダを入れる一時ファイル（権限 600）
trap 'rm -f "$tmp" "$hdr"' EXIT
[ -z "$token" ] || printf 'X-Deploy-Token: %s\n' "$token" > "$hdr"

# req <メソッド> <パス> [本文] [合言葉] [独自のヘッダ 1 か空]: 本文を $tmp に、状態コードを $code に入れる
# 独自のヘッダ（X-Connections-Request: 1）は書き込みに付ける
code=000
req() {
  local method="$1" path="$2" body="${3:-}" tk="${4:-}" xh="${5:-}"
  local args=(-s -o "$tmp" -w '%{http_code}' --connect-timeout 5 --max-time 20 -X "$method")
  [ -n "$tk" ] && args+=(-H "@$hdr")
  [ -n "$xh" ] && args+=(-H 'X-Connections-Request: 1')
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' --data-binary "$body")
  # -q は最初の引数（~/.curlrc を読ませない）
  code="$(curl -q "${args[@]}" "$base$path" 2>/dev/null)" || code=000
}

report() { # report <成否 0/1> <名前>
  if [ "$1" -eq 0 ]; then echo "OK $2"; else echo "NG $2"; failed=1; fi
}

body_has() { grep -qF -- "$1" "$tmp"; }

check() { # check <名前> <メソッド> <パス> <期待コード> [本文に含む文字列...]
  local name="$1" method="$2" path="$3" want="$4"; shift 4
  req "$method" "$path"
  local ok=0 s
  [ "$code" = "$want" ] || ok=1
  for s in "$@"; do body_has "$s" || ok=1; done
  report "$ok" "$name"
}

check_hidden() { # 403 か 404
  req GET "$2"
  local ok=1
  { [ "$code" = 403 ] || [ "$code" = 404 ]; } && ok=0
  report "$ok" "$1"
}

check "GET / は画面を返す" GET / 200 '<div id="root">'
# header_has <名前> <パス> <ヘッダの名前> <含む文字列>: 応答のヘッダを確かめる
header_has() {
  local ok=1
  curl -q -s -o /dev/null -D - --connect-timeout 5 --max-time 20 "$base$2" 2>/dev/null \
    | tr -d '\r' | grep -i "^$3:" | grep -qiF -- "$4" && ok=0
  report "$ok" "$1"
}
header_has "GET / に Cache-Control: no-cache が付く" / cache-control no-cache
header_has "GET /sw.js に Cache-Control: no-cache が付く" /sw.js cache-control no-cache
header_has "GET /sw.js は JavaScript" /sw.js content-type javascript
header_has "GET /manifest.webmanifest は manifest+json" /manifest.webmanifest content-type application/manifest+json
header_has "GET /s/… に X-Robots-Tag: noindex が付く" /s/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA x-robots-tag noindex
header_has "GET /api/health は no-store" /api/health cache-control no-store
check "GET /api/health は ok と db" GET /api/health 200 '"ok":true' '"db":true'
check "GET /api/nope は NOT_FOUND" GET /api/nope 404 '"code":"NOT_FOUND"'
check "GET /some/spa/path は画面を返す" GET /some/spa/path 200 '<div id="root">'
check_hidden "GET /_private/config.php は見えない" /_private/config.php
check_hidden "GET /_private/src/Kernel.php は見えない" /_private/src/Kernel.php
check_hidden "GET /_private/var/ は見えない" /_private/var/
check_hidden "GET /_private/vendor/autoload.php は見えない" /_private/vendor/autoload.php

req GET /api/_ops/probe
ok=1; [ "$code" = 403 ] && ok=0
report "$ok" "GET /api/_ops/probe は合言葉なしで 403"

# 独自のヘッダのない書き込みは、アプリが 403 CSRF で断る
req POST /api/nope
ok=1; [ "$code" = 403 ] && body_has '"code":"CSRF"' && ok=0
report "$ok" "POST /api/nope（ヘッダなし）は 403 CSRF"

# PUT が、サーバの手前で止められずにアプリまで届く（更新の API が PUT を使うため）
req PUT /api/nope '{"name":"x"}' "" 1
ok=1; [ "$code" = 404 ] && body_has '"code":"NOT_FOUND"' && ok=0
report "$ok" "PUT /api/nope は 404 NOT_FOUND（アプリまで届く）"

# --- 利用者（ブラウザの鍵。利用者は作らない） ---
req GET /api/me
ok=1; [ "$code" = 200 ] && body_has '"user":null' && { body_has '"accounts_open":true' || body_has '"accounts_open":false'; } && ok=0
report "$ok" "GET /api/me は鍵なしで user が null、accounts_open が真偽値"

req GET /api/definitions
ok=1; [ "$code" = 401 ] && body_has '"code":"UNAUTHENTICATED"' && ok=0
report "$ok" "GET /api/definitions はログインなしで 401"

req GET /api/places
ok=1; [ "$code" = 401 ] && body_has '"code":"UNAUTHENTICATED"' && ok=0
report "$ok" "GET /api/places はログインなしで 401"

# やめた経路（Google ログイン、代替のログイン、ログアウト）は、アプリが 404 で断る
for gone in google dev-login logout; do
  req POST "/api/auth/$gone" '{}' "" 1
  ok=1; [ "$code" = 404 ] && body_has '"code":"NOT_FOUND"' && ok=0
  report "$ok" "POST /api/auth/$gone は 404（やめた経路）"
done

# Host を別の名前にすると、アプリは 421 で断る。ホスティングによっては、手前の仕組みが別のサイトへ振り分けるので、200 でなければよい
code="$(curl -q -s -o "$tmp" -w '%{http_code}' --connect-timeout 5 --max-time 20 -H 'Host: other.example.net' "$base/api/health" 2>/dev/null)" || code=000
ok=1; [ "$code" != 200 ] && [ "$code" != 000 ] && ok=0
report "$ok" "別の Host の GET /api/health は 200 にならない"

if [ -n "$token" ]; then
  # 実際に登録されそうな本文。これが止められるなら、アプリが使えないので NG にする
  bodies=(
    '{"name":"Dock"}'
    '{"url":"https://example.com/products/tb4-dock?ref=top&color=black#spec"}'
    '{"name":"USB-C ケーブル (1.8m / 240W) \"E-Marker\" 付き","note":"机の裏 → 右奥。HDMI 2.1 と DP 1.4 を select して使う"}'
    '{"kind":"device","maker":"サンプル電機","model":"XD-100","name":"USB-C ドッキングステーション & 充電器 #2","purchase_url":"https://example.com/item?id=12&color=black#spec","manual_url":null,"memo":"机の下に置く。\n電源は 100W 以上を使う","width_cm":12.5,"depth_cm":4,"height_cm":null,"cable_length_cm":null,"ports":[{"label":"入力 (PD)","shape":"usb-c","gender":"female","standard":"USB PD 3.0"},{"label":"映像","shape":"hdmi","gender":"female","standard":"HDMI 2.0"},{"label":"有線 LAN","shape":"rj45","gender":"female","standard":"1000BASE-T"}]}'
  )
  # 1 KB ほどの本文（どのホストでも、確実に通る大きさ）。巨大な本文は、ホストごとに結果が違うのでここでは試さない
  pad="$(head -c 1024 /dev/zero | tr '\0' 'a')"
  bodies+=("{\"pad\":\"$pad\"}")
  i=0
  for b in "${bodies[@]}"; do
    i=$((i + 1))
    req POST /api/_ops/echo "$b" "$token"
    ok=0
    [ "$code" = 200 ] || ok=1
    n="$(printf '%s' "$b" | wc -c)" # バイト数（日本語を含むので、文字数ではない）
    body_has "\"received_bytes\":${n}" || ok=1
    report "$ok" "POST /api/_ops/echo 本文 $i は長さが一致"
  done
  # 攻撃に見える本文。WAF が止める（403）のは正しい動きなので、結果を記録するだけで、NG にしない。
  # ここで 403 が出ても、WAF の除外を足さない（このアプリは、こういう本文を必要としない）
  probes=(
    '{"url":"https://example.com/a?b=1&c=<script>alert(1)</script>"}'
    '{"note":"select * from users where 1=1; drop table x"}'
  )
  i=0
  for b in "${probes[@]}"; do
    i=$((i + 1))
    req POST /api/_ops/echo "$b" "$token"
    echo "INFO 攻撃に見える本文 $i の状態コード: $code"
  done
else
  echo "SKIP POST /api/_ops/echo（合言葉が渡されていないので確認しない）"
fi

exit "$failed"
