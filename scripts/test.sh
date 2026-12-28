#!/usr/bin/env bash
# api、web、tools/deploy のテストを順に実行する。存在するものだけ。どれかが失敗したら 0 以外で終わる
set -euo pipefail
cd "$(dirname "$0")/.."

status=0

# X-Powered-By が応答に出ていないこと（PHP のバージョンを知らせない）
no_powered_by() {
  local headers
  headers="$(curl -q -sS -D - -o /dev/null "$1")" || return 1
  if printf '%s' "$headers" | grep -qi '^x-powered-by:'; then
    echo "NG /api/health の応答に X-Powered-By がある" >&2
    return 1
  fi
  echo "OK /api/health の応答に X-Powered-By がない"
}

[ -f .env.dev ] || cp .env.dev.example .env.dev

if [ -f api/composer.json ]; then
  echo "== api =="
  docker compose --env-file .env.dev up -d --build --wait
  docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit' || status=1
fi

if [ -f web/package.json ]; then
  echo "== web =="
  pnpm --dir web exec vitest run || status=1
  pnpm --dir web exec tsc -b || status=1
fi

if [ -f tools/deploy/package.json ]; then
  echo "== tools/deploy =="
  pnpm --dir tools/deploy exec vitest run || status=1
  pnpm --dir tools/deploy exec tsc --noEmit || status=1
  # FTP の結合テスト。テスト用の FTP サーバと、同じネットワークの node のコンテナで実行する。
  # 後片付けは、このテスト用のコンテナとボリュームだけ（down -v は他のボリュームも消すので使わない）
  echo "== tools/deploy (FTP 結合テスト) =="
  ftp="docker compose --env-file .env.dev --profile ftp-test"
  {
    $ftp up -d --wait ftp \
      && $ftp run --rm --user "$(id -u):$(id -g)" ftp-test-runner
  } || status=1
  $ftp rm -sf ftp ftp-test-runner > /dev/null 2>&1 || true
  docker volume rm -f connections_ftp-data > /dev/null 2>&1 || true
fi

if [ -f scripts/build-dist.sh ] && [ -f scripts/smoke.sh ]; then
  echo "== dist =="
  source .env.dev
  dc="docker compose --env-file .env.dev --profile dist"
  {
    scripts/build-dist.sh \
      && scripts/check-bundle.sh \
      && $dc up -d --build dist \
      && $dc restart dist \
      && $dc up -d --wait dist \
      && curl -sS -f -X POST -H 'X-Deploy-Token: dev-token' "http://localhost:${DIST_PORT}/api/_ops/migrate" > /dev/null \
      && scripts/smoke.sh "http://localhost:${DIST_PORT}" dev-token \
      && no_powered_by "http://localhost:${DIST_PORT}/api/health"
  } || status=1

  # 通しの確認（Playwright）。dist が立っているうちに、同じネットワークの名前空間のコンテナで実行する
  echo "== e2e =="
  users_now() {
    $dc exec -T db mysql -N -uconnections -pconnections connections -e "SELECT COUNT(*) FROM users WHERE system_key IS NULL" 2>/dev/null || echo '?'
  }
  before="$(users_now)"
  if [ ! -d e2e/node_modules ]; then
    echo "e2e の依存が入っていません: PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm --dir e2e install --frozen-lockfile" >&2
    status=1
  elif ! $dc --profile e2e run --rm --user "$(id -u):$(id -g)" e2e; then
    echo "e2e が失敗しました。画像と記録は e2e/test-results/ にあります" >&2
    status=1
  fi
  # 後片付けの確認: e2e の後に、利用者（汎用の定義の持ち主を除く）が、前より増えていないこと
  # （e2e の利用者には、見分ける印が無い。開発サーバと同じ DB なので、数を比べる。
  # 「はじめる」の片付けが、もう戻れない古い利用者を消して、前より減ることはある）
  after="$(users_now)"
  # 数が読めない（数字でない、空の出力）ときも、失敗にする
  if ! [[ "$before" =~ ^[0-9]+$ && "$after" =~ ^[0-9]+$ ]] || [ "$after" -gt "$before" ]; then
    echo "e2e のテスト用の利用者が残っています（前 ${before} 人、後 ${after} 人）" >&2
    status=1
  fi
  $dc --profile e2e rm -sf e2e > /dev/null 2>&1 || true
fi

exit $status
