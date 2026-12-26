#!/usr/bin/env bash
# 手元だけで、デプロイの通し稽古をする（本物のサーバには一切つながない）。
# 手元の FTP サーバ（trial-ftp）に送り、Apache（trial-web）で配って、deploy.sh の 13 の手順を最後まで通す。
# 作業ツリーがきれい（コミット済み）なときだけ動く（deploy.sh がそう要求する）。失敗しても、後片付けは必ず行う
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env.dev ] || cp .env.dev.example .env.dev
# shellcheck disable=SC1091
source .env.dev
ftp_port="${FTP_TEST_PORT:-21408}"
trial_port="${TRIAL_PORT:-26408}"
dc=(docker compose --env-file .env.dev --profile ftp-test)
neighbor="other-site.example.com/index.html"
neighbor_text="other-site-original-content"
trial_db="connections_trial"
[ ! -e .env.trial ] || { echo ".env.trial が既にあります。消してから実行してください" >&2; exit 1; }

# 外から止められた（TERM、INT、HUP）ときの、シグナルの名前。EXIT の後片付けが、成功と出さないために使う
stopped_by=""
on_signal() {
  stopped_by="$1"
  exit "$2"
}
trap 'on_signal TERM 143' TERM
trap 'on_signal INT 130' INT
trap 'on_signal HUP 129' HUP

cleanup() {
  local status=$?
  set +e
  # 後片付けの途中では、もう止まらない
  trap '' TERM INT HUP
  if [ -n "$stopped_by" ] && [ "$status" -eq 0 ]; then status=1; fi
  echo "== 後片付け =="
  rm -f .env.trial .rehearse-run*.log
  "${dc[@]}" rm -sf trial-web trial-ftp > /dev/null 2>&1
  docker volume rm -f connections_trial-ftp-data > /dev/null 2>&1
  # 稽古の DB を消す
  "${dc[@]}" exec -T -e MYSQL_PWD=root db mysql -uroot -e "DROP DATABASE IF EXISTS $trial_db;" > /dev/null 2>&1
  if [ -n "$stopped_by" ]; then
    echo "稽古: 失敗（外から止められました。$stopped_by。終了コード $status）"
  elif [ "$status" -eq 0 ]; then
    echo "稽古: 成功"
  else
    echo "稽古: 失敗（終了コード $status）"
  fi
  exit "$status"
}
trap cleanup EXIT

echo "== 稽古の準備 =="
"${dc[@]}" up -d --wait db trial-ftp
# 稽古の DB は、PHPUnit の DB（connections_test）とは別に、空から作る。deploy.sh の手順 4 のテストが
# connections_test にテーブルを残すので、同じ DB では 1 回目の migrate が「適用なし」になり、migration を確かめられない
"${dc[@]}" exec -T -e MYSQL_PWD=root db mysql -uroot -e "
  DROP DATABASE IF EXISTS $trial_db;
  CREATE DATABASE $trial_db CHARACTER SET utf8mb4;
  GRANT ALL PRIVILEGES ON $trial_db.* TO 'connections'@'%';"
# 送り先（目印つき）と、隣のサイトに見立てたフォルダを作る。送り先は Apache が読めるようにする
"${dc[@]}" exec -T trial-ftp sh -c "
  set -e
  cd /ftp/deploy
  mkdir -p trial.example.com other-site.example.com
  echo connections-app > trial.example.com/.connections-app
  printf '%s' '$neighbor_text' > $neighbor
  chown -R deploy:deploy trial.example.com other-site.example.com
  chmod 755 trial.example.com other-site.example.com
  chmod 644 trial.example.com/.connections-app $neighbor"
"${dc[@]}" up -d --build trial-web

( umask 077
  {
    echo "FTP_HOST=127.0.0.1"
    echo "FTP_PORT=$ftp_port"
    echo "FTP_INSECURE=1"
    echo "FTP_USER=deploy"
    echo "FTP_PASSWORD=deploy-pass"
    echo "DEPLOY_DIR=trial.example.com"
    echo "APP_URL=http://localhost:$trial_port"
    echo "DEPLOY_TOKEN=$(openssl rand -hex 32)"
    echo "DB_HOST=db"
    echo "DB_PORT=3306"
    echo "DB_NAME=$trial_db"
    echo "DB_USER=connections"
    echo "DB_PASSWORD=connections"
    echo "GOOGLE_CLIENT_ID=000000000000-trial.apps.googleusercontent.com"
    echo "ALLOWED_EMAILS=user@example.com"
  } > .env.trial )
chmod 600 .env.trial

for run in 1 2; do
  echo "== 稽古のデプロイ $run 回目 =="
  scripts/deploy.sh trial --yes 2>&1 | tee ".rehearse-run$run.log"
  [ "${PIPESTATUS[0]}" -eq 0 ] || { rm -f .rehearse-run*.log; exit 1; }
done
if ! grep -Eq '^送る [01] 件、消す 0 件' .rehearse-run2.log; then
  echo "2 回目の件数が想定と違います（送る 0 件か 1 件、消す 0 件のはず）" >&2; rm -f .rehearse-run*.log; exit 1
fi
# 空の DB への 1 回目は、すべての migration を適用し、2 回目は何も適用しない
# 結果をいったん変数に受ける（pipefail の下で grep -q をパイプの後ろに置くと、前の grep が SIGPIPE で止まり、失敗と判断されうる）
migrate_lines="$(grep -E '^migrate: ' .rehearse-run1.log || true)"
for f in api/migrations/*.sql; do
  if [[ "$migrate_lines" != *"\"$(basename "$f")\""* ]]; then
    echo "1 回目の migrate で $(basename "$f") が適用されていません" >&2; rm -f .rehearse-run*.log; exit 1
  fi
done
if ! grep -Eq '^migrate: "applied":\[\]$' .rehearse-run2.log; then
  echo "2 回目の migrate が、何かを適用しました（何も適用しないはず）" >&2; rm -f .rehearse-run*.log; exit 1
fi
# 汎用の定義は、1 回目に一覧の件数だけ作られ、2 回目は何も変わらない
generic_count="$(grep -cE "^[[:space:]]*'key' => '" api/src/Definitions/generic_definitions.php || true)"
if ! grep -Fxq "generic: \"generic\":{\"created\":${generic_count},\"updated\":0,\"hidden\":0}" .rehearse-run1.log; then
  echo "1 回目の migrate で、汎用の定義が ${generic_count} 件作られていません" >&2; rm -f .rehearse-run*.log; exit 1
fi
if ! grep -Fxq 'generic: "generic":{"created":0,"updated":0,"hidden":0}' .rehearse-run2.log; then
  echo "2 回目の migrate で、汎用の定義が変わりました（何も変わらないはず）" >&2; rm -f .rehearse-run*.log; exit 1
fi
rm -f .rehearse-run*.log

echo "== 設定ファイルの権限 =="
mode="$("${dc[@]}" exec -T trial-ftp stat -c '%a' /ftp/deploy/trial.example.com/_private/config.php)"
[ "$mode" = 600 ] || { echo "config.php の権限が 600 ではありません（$mode）" >&2; exit 1; }
echo "config.php は 600"

echo "== 隣のフォルダが変わっていないこと =="
now="$("${dc[@]}" exec -T trial-ftp cat "/ftp/deploy/$neighbor")"
[ "$now" = "$neighbor_text" ] || { echo "隣のフォルダの中身が変わっています" >&2; exit 1; }
listing="$("${dc[@]}" exec -T trial-ftp ls -A /ftp/deploy/other-site.example.com)"
[ "$listing" = "index.html" ] || { echo "隣のフォルダにファイルが増減しています" >&2; exit 1; }
echo "隣のフォルダは元のまま"
