#!/usr/bin/env bash
# サーバの環境を調べる: scripts/probe.sh <staging|production|trial>
# .env.<環境> の APP_URL と DEPLOY_TOKEN だけを読み、GET /api/_ops/probe の応答（JSON）だけを出す。
# URL と合言葉は、出力にも、コマンドの引数にも載せない。
# Authorization ヘッダが PHP に届くかを測るために、意味のない値（probe-dummy）を付けて送る
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "$*" >&2; exit 1; }
[ "$#" -eq 1 ] || { echo "使い方: scripts/probe.sh <staging|production|trial>" >&2; exit 2; }
case "$1" in staging | production | trial) ;; *) echo "使い方: scripts/probe.sh <staging|production|trial>" >&2; exit 2 ;; esac
envfile=".env.$1"
[ -f "$envfile" ] || die "$envfile がありません"
mode="$(stat -c '%a' "$envfile" 2> /dev/null || stat -f '%Lp' "$envfile")"
[ "$mode" = 600 ] || die "$envfile の権限が 600 ではありません"

# KEY=VALUE の行から、値を 1 つ取り出す（実行も展開もしない。1 組の引用符だけ外す）
get() {
  local line val=""
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    [[ "$line" == "$1="* ]] || continue
    val="${line#*=}"
    if [ "${#val}" -ge 2 ] && { [[ "$val" == \"*\" ]] || [[ "$val" == \'*\' ]]; }; then val="${val:1:${#val}-2}"; fi
  done < "$envfile"
  printf '%s' "$val"
}
APP_URL="$(get APP_URL)"; DEPLOY_TOKEN="$(get DEPLOY_TOKEN)"
[[ "$APP_URL" =~ ^https?://[A-Za-z0-9.:/_-]+$ ]] || die "APP_URL の形が正しくありません"
[ "$1" = trial ] || [[ "$APP_URL" == https://* ]] || die "APP_URL は https:// で始めてください"
[[ "$DEPLOY_TOKEN" =~ ^[A-Za-z0-9_-]{32,}$ ]] || die "DEPLOY_TOKEN の形が正しくありません"
APP_URL="${APP_URL%/}"

out="$(mktemp)"
trap 'rm -f "$out"' EXIT
code="$(printf 'url = "%s/api/_ops/probe"\nheader = "X-Deploy-Token: %s"\nheader = "Authorization: Bearer probe-dummy"\n' "$APP_URL" "$DEPLOY_TOKEN" \
  | curl -q -s -o "$out" -w '%{http_code}' --connect-timeout 10 --max-time 60 --config - 2> /dev/null || true)"
[ "$code" = 200 ] || die "probe に失敗しました（状態コード $code）"
cat "$out"
echo
