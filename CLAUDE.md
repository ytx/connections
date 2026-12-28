# connections

家電・PC の結線を管理する Web アプリ。Web だけのアプリなので、`~/git/my_pve/docs/app-dev.md`（Electron / Android / iPhone）には該当しない。

## 文書

- 設計書: `docs/superpowers/specs/2026-12-23-connections-design.md`
- 計画: `docs/superpowers/plans/2026-12-23-foundation-and-deploy.md`
- 計画（区切り 3、Google ログイン）: `docs/superpowers/plans/2026-12-23-google-login.md`
- 計画（区切り 4、機器の定義と取り込み）: `docs/superpowers/plans/2026-12-23-definitions.md`
- 計画（区切り 5、実物と結線図）: `docs/superpowers/plans/2026-12-23-wiring-diagram.md`
- 計画（区切り 6、配置図とケーブルの長さ）: `docs/superpowers/plans/2026-12-24-floor-plan.md`
- 計画（区切り 7、図の単位と画面の構成）: `docs/superpowers/plans/2026-12-25-diagrams-and-layout.md`
- 計画（区切り 8、定義を楽にする）: `docs/superpowers/plans/2026-12-26-easy-definitions.md`
- 計画（区切り 9、アプリの枠と見た目）: `docs/superpowers/plans/2026-12-26-app-shell.md`
- 計画（区切り 9 の続き、左のパネルと帯の直し）: `docs/superpowers/plans/2026-12-27-panel-split.md`
- 計画（区切り 10、一覧と結線の直し）: `docs/superpowers/plans/2026-12-27-list-and-reconnect.md`
- 計画（区切り 11、ブラウザの鍵で見分ける）: `docs/superpowers/plans/2026-12-27-token-login.md`
- 計画（区切り 12、一覧の入力から足す）: `docs/superpowers/plans/2026-12-28-quick-add.md`
- 計画（区切り 12 の続き、確認の後の直し）: `docs/superpowers/plans/2026-12-28-after-quick-add.md`
- 計画（区切り 13、PWA と公開リンク）: `docs/superpowers/plans/2026-12-28-pwa-and-share.md`
- 記録: `docs/journal/`（区切りごと。公開される。実名を書かない）
- デプロイの手引き: `docs/setup-lolipop.md`

## 手元の開発

- 起動: `scripts/dev.sh`（`.env.dev` は `.env.dev.example` から作る。Git の管理外）
- テスト: `scripts/test.sh`
- デプロイの通し稽古: `scripts/rehearse-deploy.sh`（手元の FTP サーバを相手に、`deploy.sh` を最初から最後まで試す）
- デプロイ: `scripts/deploy.sh <staging|production>`。本番は、利用者が端末で実行する（エージェントからは実行できない）
- サーバの環境の調査: `scripts/probe.sh <staging|production|trial>`
- 手元で使うポートは、台帳の 22408〜25408 に加えて、稽古用の 20408、21408、26408（127.0.0.1 だけ）
- PHP と Composer は Docker の中で動かす（この機械には無い）。

## Global Constraints

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron は 5個以内、5分以上の間隔。この計画では cron を使わない。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。
- PHP の設定を `.htaccess`（`php_value`、`php_flag`）や php.ini に書かない。必要な設定はコードの中で行う。
- API の認証に `Authorization` ヘッダを使わない。デプロイ用の合言葉は `X-Deploy-Token` ヘッダで送る。
- API のパスに `admin.cgi`、`bbs.cgi`、`wp-admin`、`wp-login.php`、`xmlrpc.php`、`mt.cgi` を使わない。
- サーバの外から MySQL につながない。
- デプロイ先のフォルダの外には、何も書かず、何も消さない。
- 秘密の値、ドメイン名、ホスト名、アカウント名、フォルダ名を、リポジトリのファイルに書かない。例には `connections.example.com` を使う。
- デプロイは手元から行う。GitHub には秘密の値を預けない。GitHub Actions はテストだけを実行する。
- 接続情報は `.env.staging` と `.env.production`（Git の管理外）に置く。エージェントは、これらのファイルの中身を表示しない、会話に書かない。
- デプロイ用の道具は、ホスト名、アカウント名、デプロイ先のフォルダ名を出力しない（出力が記録や記事に貼られても困らないようにするため）。
- 本番へのデプロイは、毎回、利用者の承認を得てから実行する。
- 本番へのデプロイは、区切りごとには行わない。最後の区切りで、まとめて行う（利用者の決定、2026-12-23）。区切りごとの確認は確認用の環境で行い、main へのマージは区切りごとに続ける。本番は、区切り 3（Google ログイン）の状態。main は、区切り 12（一覧の入力から足す）まで。
- 画面と API は同じドメイン。API は `/api/` の下。
- 公開されないファイルは `_private/` に置く。
- Composer で入れる実行時のライブラリは無い（0 個）。開発用は PHPUnit だけ。
- コミットは、実行中の計画に書かれたブランチに行う（区切り 13 の計画なら `feat/pwa-and-share`。区切り 12 までは、main に入った）。main へのマージと push は、利用者の指示を受けてから行う。
- `articles/` は Git の管理外。下書きはそこに書くが、コミットしない。
