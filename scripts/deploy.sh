#!/usr/bin/env bash
# 手元から共用サーバへデプロイする: scripts/deploy.sh <staging|production|trial> [--yes]
# 間違った状態（引数、接続情報、作業ツリー、ブランチ、端末、テスト）では、サーバに一切つながずに止まる。
# 接続情報は、子のプロセスの環境変数だけで渡す（コマンドの引数に載せない）。出力に URL・ホスト・フォルダ・合言葉を出さない
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "$*" >&2; exit 1; }
usage() { echo "使い方: scripts/deploy.sh <staging|production|trial> [--yes]" >&2; exit 2; }

# 1. 引数
[ "$#" -ge 1 ] && [ "$#" -le 2 ] || usage
target="$1"; yes=0
case "$target" in staging | production | trial) ;; *) usage ;; esac
if [ "$#" -eq 2 ]; then
  [ "$2" = "--yes" ] || usage
  [ "$target" != production ] || die "production では --yes は使えません（端末で yes と入力して確認します）"
  yes=1
fi

# 2. 接続情報（.env.<環境>）。存在と権限を確かめ、15 個のキーだけを安全に読む（実行も展開もしない）
envfile=".env.$target"
[ -f "$envfile" ] || die "$envfile がありません。.env.deploy.example を $envfile に写し、値を書いて、chmod 600 $envfile してください"
mode="$(stat -c '%a' "$envfile" 2> /dev/null || stat -f '%Lp' "$envfile")"
[ "$mode" = 600 ] || die "$envfile の権限が 600 ではありません。chmod 600 $envfile を実行してください"
required="FTP_HOST FTP_USER FTP_PASSWORD DEPLOY_DIR APP_URL DEPLOY_TOKEN DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD GOOGLE_CLIENT_ID"
allowed="$required ALLOWED_EMAILS FTP_PORT FTP_INSECURE"
conn=() # KEY=VALUE の並び。子のプロセスにだけ渡す（自分の環境には入れない）
n=0
while IFS= read -r line || [ -n "$line" ]; do
  n=$((n + 1)); line="${line%$'\r'}"
  case "$line" in '' | '#'*) continue ;; esac
  [[ "$line" =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]] || die "$envfile の $n 行目が KEY=VALUE の形ではありません"
  key="${BASH_REMATCH[1]}"; val="${BASH_REMATCH[2]}"
  case " $allowed " in *" $key "*) ;; *) die "$envfile に知らないキーがあります: $key" ;; esac
  if [ "${#val}" -ge 2 ] && { [[ "$val" == \"*\" ]] || [[ "$val" == \'*\' ]]; }; then val="${val:1:${#val}-2}"; fi
  conn+=("$key=$val")
done < "$envfile"
get() { local kv v=""; for kv in "${conn[@]}"; do [ "${kv%%=*}" = "$1" ] && v="${kv#*=}"; done; printf '%s' "$v"; }
for key in $required; do [ -n "$(get "$key")" ] || die "$envfile に $key の値がありません"; done
APP_URL="$(get APP_URL)"; DEPLOY_TOKEN="$(get DEPLOY_TOKEN)"
[[ "$APP_URL" =~ ^https?://[A-Za-z0-9.:/_-]+$ ]] || die "APP_URL の形が正しくありません"
# 稽古（trial）のほかは https:// だけ。合言葉を平文で送らないため（値は出さない）
[ "$target" = trial ] || [[ "$APP_URL" == https://* ]] || die "APP_URL は https:// で始めてください（trial 以外では http:// は使えません）"
[[ "$DEPLOY_TOKEN" =~ ^[A-Za-z0-9_-]{32,}$ ]] || die "DEPLOY_TOKEN は 32 文字以上の英数字（openssl rand -hex 32）にしてください"
# 同じ文字ばかり（例の 0 など）や、文字の種類が 8 未満の値は、推測できるので使わない（値は出さない）
[ "$(printf '%s' "$DEPLOY_TOKEN" | fold -w1 | sort -u | wc -l)" -ge 8 ] \
  || die "DEPLOY_TOKEN の文字の種類が少なすぎます。openssl rand -hex 32 で作り直してください"
APP_URL="${APP_URL%/}"
# Google のログインの設定。サーバにつなぐ前に形を確かめる。どちらも、値は出さずにキーの名前だけを出す
GOOGLE_CLIENT_ID="$(get GOOGLE_CLIENT_ID)"; ALLOWED_EMAILS="$(get ALLOWED_EMAILS)"
[[ "$GOOGLE_CLIENT_ID" =~ ^[0-9a-z-]+\.apps\.googleusercontent\.com$ ]] \
  || die "GOOGLE_CLIENT_ID の形が正しくありません（例: 123456789012-xxxx.apps.googleusercontent.com）"
if [ -n "$ALLOWED_EMAILS" ]; then
  [[ "$ALLOWED_EMAILS" =~ ^[A-Za-z0-9._%+@,\ -]+$ ]] \
    || die "ALLOWED_EMAILS に使えない文字があります（英数字と . _ % + - @ , 空白だけ）"
  # 空でない値は、アドレスが 1 つ以上あること（区切りだけだと、サーバは「だれも入れない」とみなす）。各要素は、前後の空白を除いてアドレスの形
  addr_re='^[^@ ,]+@[^@ ,]+\.[^@ ,]+$'; addr_count=0
  IFS=',' read -r -a addr_list <<< "$ALLOWED_EMAILS,"
  for addr in "${addr_list[@]}"; do
    addr="${addr#"${addr%%[![:space:]]*}"}"; addr="${addr%"${addr##*[![:space:]]}"}"
    [ -n "$addr" ] || continue
    [[ "$addr" =~ $addr_re ]] || die "ALLOWED_EMAILS にアドレスの形でない要素があります"
    addr_count=$((addr_count + 1))
  done
  [ "$addr_count" -ge 1 ] || die "ALLOWED_EMAILS にアドレスがありません（区切りだけの値は使えません。だれでも入れるなら、値を空にします）"
fi
# 子のプロセスに接続情報を渡して実行する（export は組み込みなので、引数に載らない）
with_conn() { ( export "${conn[@]}"; exec "$@" ); }

# 3. 作業ツリーが空であること。production は main で、手元の origin/main と同じコミット（fetch はしない）
# 変数に入れてから調べる（git status が失敗したときに、きれいな状態とみなさず set -e で止めるため）
status_out="$(git status --porcelain)"
[ -z "$status_out" ] || die "作業中の変更があります。コミットするか片付けてから実行してください"
sha="$(git rev-parse HEAD)"
if [ "$target" = production ]; then
  [ "$(git rev-parse --abbrev-ref HEAD)" = main ] || die "production は main ブランチからだけ出せます"
  [ "$sha" = "$(git rev-parse --verify -q refs/remotes/origin/main || true)" ] \
    || die "手元の main が origin/main と違います。push してから実行してください"
  # 確認は端末から読む。端末が無ければ、つなぐ前に止める
  { : < /dev/tty; } 2> /dev/null || die "production は端末が要ります（確認の入力を /dev/tty から読みます）"
fi

# 4. テスト
scripts/test.sh

# 5. dist/ を作る
scripts/build-dist.sh

# 6. 設定ファイルを dist/_private/config.php に書く。どんな終わり方でも（成功・失敗・シグナル）、秘密を含むこのファイルと一時ファイルを消す
out=""
cleanup() { rm -f "$out" dist/_private/config.php; }
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
app_env=staging; [ "$target" != production ] || app_env=production
cli() { with_conn env APP_ENV="$app_env" RELEASE="$sha" pnpm --dir tools/deploy exec tsx src/cli.ts "$@"; }
cli render-config

# 7. 送る件数と消す件数
plan="$(cli dry-run)"
echo "$plan"
send="$(printf '%s' "$plan" | sed -n 's/^送る \([0-9]*\) 件、消す \([0-9]*\) 件.*/\1/p')"
del="$(printf '%s' "$plan" | sed -n 's/^送る \([0-9]*\) 件、消す \([0-9]*\) 件.*/\2/p')"
[ -n "$send" ] && [ -n "$del" ] || die "dry-run の結果を読み取れませんでした"

# 8. production は、人が端末で yes と入力したときだけ進む（ステージングもインターネットに出ているので、空の警告はどちらにも出す）
[ -n "$ALLOWED_EMAILS" ] || echo "ALLOWED_EMAILS が空です。だれでもログインできます"
if [ "$target" = production ]; then
  read -r -p "本番に、送る $send 件、消す $del 件。続けますか（yes と入力）: " answer < /dev/tty
  [ "$answer" = yes ] || die "中止しました"
fi

# 9. 送る
cli deploy

# 10〜12 は、送り終わったあとの手順。失敗したときは、サーバがどんな状態かを必ず伝えて終わる
post_fail() { # post_fail <失敗した手順> [追加の文]
  {
    echo "新しいファイルは、すでにサーバに送り終わっています。失敗した手順: $1。"
    [ -z "${2:-}" ] || echo "$2"
    echo "同じコマンドをもう一度実行しても安全です（送り済みのファイルは送り直しません）。"
  } >&2
  exit 1
}

# 10. migrate。合言葉は curl の設定を標準入力から渡す（引数に載せない）。失敗の文に URL を出さない。
# -q は最初の引数（~/.curlrc を読ませない）。本文のない POST にも Content-Length: 0 を付ける
out="$(mktemp)"
fetch() { # fetch <メソッド> <パス> [合言葉]: 状態コードを出力し、本文を $out に入れる
  {
    printf 'url = "%s%s"\n' "$APP_URL" "$2"
    [ -z "${3:-}" ] || printf 'header = "X-Deploy-Token: %s"\n' "$3"
    [ "$1" != POST ] || printf 'header = "Content-Length: 0"\n'
  } | curl -q -s --config - -X "$1" -o "$out" -w '%{http_code}' --connect-timeout 10 --max-time 120 2> /dev/null || true
}
code="$(fetch POST /api/_ops/migrate "$DEPLOY_TOKEN")"
[ "$code" = 200 ] || post_fail "migrate（状態コード ${code:-000}）" "データベースは更新されていない（または途中までしか更新されていない）可能性があります。"
echo "migrate: $(grep -o '"applied":\[[^]]*\]' "$out" || echo '適用した一覧を読み取れませんでした')"
# 汎用の定義を合わせた件数（作った、直した、隠した）。応答のほかのキーは見ない
echo "generic: $(grep -o '"generic":{[^}]*}' "$out" || echo '汎用の定義の件数を読み取れませんでした')"

# 11. 外からの確認
SMOKE_TOKEN="$DEPLOY_TOKEN" SMOKE_DEV_LOGIN=absent scripts/smoke.sh "$APP_URL" || post_fail "外からの確認（smoke）" "migrate は成功しています。"

# 12. 動いているのが、いま出したコミットであること。opcache が古いファイルを少しの間返すことがあるので、2 秒おきに 5 回まで確かめる
matched=0
for attempt in 1 2 3 4 5; do
  code="$(fetch GET /api/health)"
  if [ "$code" = 200 ] && grep -qF "\"release\":\"$sha\"" "$out"; then matched=1; break; fi
  [ "$attempt" -eq 5 ] || sleep 2
done
[ "$matched" -eq 1 ] || post_fail "動いている版の確認（health の状態コード ${code:-000}、または release が、いま出したコミットと違う）" "migrate と smoke は成功しています。"

# 13. 完了（URL は出さない）
echo "$target に ${sha:0:7} を出しました"
