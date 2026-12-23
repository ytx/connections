# connections

家電・PC の結線（どの機器のどの端子が、どの機器につながっているか）を管理する Web アプリ。
画面は Vite + React、API は PHP 8.3 以上、データは MySQL。

- 設計書: [docs/superpowers/specs/2026-12-23-connections-design.md](docs/superpowers/specs/2026-12-23-connections-design.md)
- 計画（土台とデプロイ）: [docs/superpowers/plans/2026-12-23-foundation-and-deploy.md](docs/superpowers/plans/2026-12-23-foundation-and-deploy.md)

## 画面のライブラリ

`web/` で使うもの。見た目は素の CSS（`web/src/index.css`）で、CSS のライブラリとフォームのライブラリは入れない。

| ライブラリ | 用途 |
| --- | --- |
| React | 画面 |
| React Router（`react-router`） | ページの切り替え（`web/src/app/routes.tsx`） |
| TanStack Query（`@tanstack/react-query`） | サーバのデータの取得と保持（`web/src/app/queryClient.ts`） |
| zod（軽い版の `zod/mini` から読む。関数の形の書き方: `z.optional(z.string())`） | 応答の形の検査 |
| Vitest、Testing Library、jsdom（開発用） | テスト。部品のテスト（`*.test.tsx`）だけ jsdom で動かす |

## 初回の準備

Node.js のライブラリを入れる（`scripts/test.sh` と `scripts/deploy.sh` は、自動では入れない。CI も同じ手順）。

```bash
pnpm --dir web install --frozen-lockfile
pnpm --dir tools/deploy install --frozen-lockfile
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm --dir e2e install --frozen-lockfile   # ブラウザはホストに入れない（Docker の中で動く）
```

通しの確認（Playwright）だけを動かすには、`dist` を立てた状態（`scripts/test.sh` の dist の段）で `docker compose --env-file .env.dev --profile dist --profile e2e run --rm --user "$(id -u):$(id -g)" e2e` を実行する。失敗した画像と記録は `e2e/test-results/`。

## 手元での起動

Docker（Compose）と Node.js、pnpm が要る。

```bash
scripts/dev.sh
```

`.env.dev` がなければ `.env.dev.example` から作り、DB と API のコンテナを起動する。`web/` があれば画面の開発サーバも起動する。

| 用途 | ポート |
| --- | --- |
| 配布物の確認（DIST_PORT） | 22408 |
| 画面（WEB_PORT） | 23408 |
| API（API_PORT） | 24408 |
| MySQL（DB_PORT） | 25408 |

## テスト

```bash
scripts/test.sh
```

`api`、`web`、`tools/deploy` のテストを順に実行する。存在しないものは飛ばす。

`dist` サービス（配布物の確認）は、`scripts/build-dist.sh` で `dist/` を作った後でないと起動しない。

## デプロイ

共用サーバ（ロリポップ！）へ、手元から FTPS で出す。準備は [docs/setup-lolipop.md](docs/setup-lolipop.md)。

- `scripts/deploy.sh staging`: ステージングに出す（`.env.staging` が要る）
- `scripts/deploy.sh production`: 本番に出す。main を push した後、端末で実行し、件数を見て `yes` と入力する
- `scripts/rehearse-deploy.sh`: 手元の FTP サーバで、通し稽古をする

## ライセンス

MIT
