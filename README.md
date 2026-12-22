# connections

家電・PC の結線（どの機器のどの端子が、どの機器につながっているか）を管理する Web アプリ。
画面は Vite + React、API は PHP 8.3 以上、データは MySQL。

- 設計書: [docs/superpowers/specs/2026-12-23-connections-design.md](docs/superpowers/specs/2026-12-23-connections-design.md)
- 計画（土台とデプロイ）: [docs/superpowers/plans/2026-12-23-foundation-and-deploy.md](docs/superpowers/plans/2026-12-23-foundation-and-deploy.md)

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

## ライセンス

MIT
