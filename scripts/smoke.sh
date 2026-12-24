#!/usr/bin/env bash
# 外から動作を確かめる: scripts/smoke.sh <ベース URL> [合言葉]
# 環境変数 SMOKE_DEV_LOGIN: absent（既定。代替のログインが無いこと）か present（手元の dist。あること。確認で作った利用者は、終わりに消す）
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
jar="$(mktemp)"   # Cookie の入れ物（権限 600。中身は出力しない）
trap 'rm -f "$tmp" "$hdr" "$jar"' EXIT
dev_login="${SMOKE_DEV_LOGIN:-absent}"
case "$dev_login" in absent | present) ;; *) echo "SMOKE_DEV_LOGIN は absent か present" >&2; exit 2 ;; esac
[ -z "$token" ] || printf 'X-Deploy-Token: %s\n' "$token" > "$hdr"

# req <メソッド> <パス> [本文] [合言葉] [独自のヘッダ 1 か空]: 本文を $tmp に、状態コードを $code に入れる
# 独自のヘッダ（X-Connections-Request: 1）は書き込みに付ける。jreq は、Cookie の入れ物（$jar）を読み書きして req を呼ぶ
code=000
use_jar=0
req() {
  local method="$1" path="$2" body="${3:-}" tk="${4:-}" xh="${5:-}"
  local args=(-s -o "$tmp" -w '%{http_code}' --connect-timeout 5 --max-time 20 -X "$method")
  [ -n "$tk" ] && args+=(-H "@$hdr")
  [ -n "$xh" ] && args+=(-H 'X-Connections-Request: 1')
  [ "$use_jar" -eq 1 ] && args+=(-b "$jar" -c "$jar")
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' --data-binary "$body")
  # -q は最初の引数（~/.curlrc を読ませない）
  code="$(curl -q "${args[@]}" "$base$path" 2>/dev/null)" || code=000
}

jreq() { use_jar=1; req "$@"; use_jar=0; }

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

# --- ログイン ---
req GET /api/me
ok=1; [ "$code" = 200 ] && body_has '"user":null' && ok=0
report "$ok" "GET /api/me はログインなしで user が null"
# サーバのクライアント ID が空かどうかで、にせのトークンへの答えが変わる（空: 503 LOGIN_UNAVAILABLE、あり: 401 INVALID_CREDENTIAL）。値は出さない
if grep -q '"google_client_id":""' "$tmp"; then want_code=503; want_err=LOGIN_UNAVAILABLE; else want_code=401; want_err=INVALID_CREDENTIAL; fi

req GET /api/definitions
ok=1; [ "$code" = 401 ] && body_has '"code":"UNAUTHENTICATED"' && ok=0
report "$ok" "GET /api/definitions はログインなしで 401"

req GET /api/places
ok=1; [ "$code" = 401 ] && body_has '"code":"UNAUTHENTICATED"' && ok=0
report "$ok" "GET /api/places はログインなしで 401"

req POST /api/auth/logout
ok=1; [ "$code" = 403 ] && body_has '"code":"CSRF"' && ok=0
report "$ok" "POST /api/auth/logout は独自のヘッダなしで 403"

# ID トークンの形をした、でたらめの文字列（約 900 文字。3 つの部分、base64url の文字だけ）。WAF に、本物のトークンと同じに見せる
b64url() { base64 | tr -d '\n' | tr '+/' '-_' | tr -d '='; }
fake_token="$(printf '%s' '{"alg":"RS256","kid":"smoke","typ":"JWT"}' | b64url).$(head -c 390 /dev/urandom | b64url).$(head -c 256 /dev/urandom | b64url)"
if [ "${#fake_token}" -lt 800 ]; then
  report 1 "にせのトークンを作れなかった"
else
  req POST /api/auth/google "{\"credential\":\"$fake_token\"}" "" 1
  ok=1; [ "$code" = "$want_code" ] && body_has "\"code\":\"$want_err\"" && ok=0
  [ "$code" = 403 ] && echo "INFO にせのトークンが 403 で止まった（WAF が止めている可能性）"
  report "$ok" "POST /api/auth/google は、にせのトークンを $want_code で断る"
fi

dev_body='{"email":"user@example.com","name":"x"}'
if [ "$dev_login" = absent ]; then
  req POST /api/auth/dev-login "$dev_body" "" 1
  ok=1; [ "$code" = 404 ] && body_has '"code":"NOT_FOUND"' && ok=0
  report "$ok" "代替のログインが無い"
else
  : > "$jar"
  jreq POST /api/auth/dev-login "$dev_body" "" 1
  ok=1; [ "$code" = 200 ] && ok=0
  report "$ok" "代替のログインがある"
  jreq GET /api/me
  ok=1; [ "$code" = 200 ] && body_has '"email":"user@example.com"' && ok=0
  report "$ok" "代替のログインの Cookie で GET /api/me が利用者を返す"
  # 定義を登録し、検索で見つけ、消す。名前に、実行ごとに違う印を入れる（ほかの定義と混ざらない）
  mark="smoke-$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')"
  def_name="確認用の定義 $mark"
  jreq POST /api/definitions "{\"kind\":\"device\",\"name\":\"$def_name\",\"ports\":[{\"label\":\"入力\",\"shape\":\"usb-c\",\"gender\":\"female\"}]}" "" 1
  def_id="$(sed -n 's/^{"definition":{"id":\([0-9][0-9]*\),.*/\1/p' "$tmp")"
  ok=1; [ "$code" = 201 ] && [ -n "$def_id" ] && ok=0
  report "$ok" "POST /api/definitions で定義を登録できる"
  jreq GET "/api/catalog?q=$mark"
  ok=1; [ "$code" = 200 ] && body_has "\"name\":\"$def_name\"" && ok=0
  report "$ok" "GET /api/catalog で登録した定義が見つかる"
  if [ -n "$def_id" ]; then
    jreq DELETE "/api/definitions/$def_id" "" "" 1
    ok=1; [ "$code" = 200 ] && ok=0
  else
    ok=1
  fi
  report "$ok" "DELETE /api/definitions/<id> で定義を消せる"
  # 確認で作った利用者を消す（何度実行しても、利用者が残らない）
  jreq DELETE /api/me "" "" 1
  ok=1; [ "$code" = 200 ] && ok=0
  report "$ok" "DELETE /api/me で確認用の利用者を消せる"
fi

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
