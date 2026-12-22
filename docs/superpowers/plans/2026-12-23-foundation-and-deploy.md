# 土台とデプロイ（区切り 1・2） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 何もしないアプリ（画面 1 枚と、動作確認用の API）を、ロリポップに、手元からコマンド 1 つで FTPS で安全にデプロイできる状態にし、ロリポップの未確認の事実を実測する。

**Architecture:** 画面は Vite でビルドした静的ファイル、API は素の PHP を 1 本の入口（`api/index.php`）に集める。ビルドの結果を、サーバ上のフォルダと同じ形の `dist/` に組み立て、自作のデプロイ用の道具が、前回送ったファイルの記録（マニフェスト）と比べて差分だけを送る。テーブルの変更は、合言葉付きの API を呼んで行う。

**Tech Stack:** PHP 8.3〜8.5（PDO、PHPUnit）、MySQL 8.4、React + TypeScript + Vite、Vitest、Node.js 24 + pnpm、`basic-ftp`、Docker Compose、GitHub Actions（テストだけ）

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`

**この計画の範囲:** 設計書 7 章の区切り 1 と 2。区切り 3 以降（ログイン、定義、図、PWA、運用）は、この計画の Task 9 で実測した事実をもとに、別の計画として書く。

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
- 画面と API は同じドメイン。API は `/api/` の下。
- 公開されないファイルは `_private/` に置く。
- Composer で入れる実行時のライブラリは、この計画では 0 個。開発用は PHPUnit だけ。
- コミットは `feat/foundation` ブランチに行う。main へのマージと push は、利用者の指示を受けてから行う。
- `articles/` は Git の管理外。下書きはそこに書くが、コミットしない。

## Review Focus

1. **秘密の値に記号が含まれる**：DB のパスワードに `'`、`\`、`$`、改行が含まれていても、生成した `config.php` が同じ値を返す。→ Task 7
2. **デプロイ先の指定が誤っている**：空、`/`、`web`、`..` を含む値、目印のないフォルダでは、1 ファイルも送らず、消さずに止まる。→ Task 7
3. **デプロイが途中で切れる**：送信の途中で接続が切れても、次のデプロイで同じ状態に収束する。送っていないファイルを「送った」と記録しない。→ Task 7
4. **テーブルの変更が途中で失敗する、同時に 2 回呼ばれる**：失敗したファイルは適用済みにならず、直して呼び直せば続きから進む。同時に呼ばれても、同じファイルを 2 回適用しない。→ Task 3
5. **想定外の形のリクエスト**：壊れた JSON、末尾のスラッシュ、クエリ文字列、初期ドメイン経由の `/<フォルダ名>/api/health` でも、500 にならず、正しい応答か 4xx を返す。→ Task 2

---

## ファイルの構成

```
compose.yaml                     手元の MySQL と PHP（Apache）
docker/php/Dockerfile            php:8.3-apache に pdo_mysql と mod_rewrite を足したもの
.env.dev.example                 手元のポートと DB の値の例
scripts/dev.sh                   手元の開発環境を起動する
scripts/test.sh                  全部のテストを実行する
scripts/build-dist.sh            dist/ を組み立てる
scripts/smoke.sh                 URL を受け取り、外から見た動作を確かめる

api/composer.json
api/phpunit.xml
api/public/index.php             入口。Kernel を呼ぶだけ
api/public/.htaccess             すべてを index.php に集める
api/private.htaccess             _private/ を外から読めなくする
api/config.dev.php               手元用の設定（秘密の値を含まない）
api/src/Config.php
api/src/Http/Request.php
api/src/Http/Response.php
api/src/Http/HttpError.php
api/src/Http/Router.php
api/src/Kernel.php               ルートの登録と、例外から応答への変換
api/src/Db.php
api/src/Migrator.php
api/src/Ops/OpsController.php    migrate、probe、echo
api/migrations/0001_create_app_meta.sql
api/tests/…                      src と同じ形

web/package.json, vite.config.ts, index.html
web/public/.htaccess             SPA の振り分けと、_private/ の拒否
web/src/main.tsx, App.tsx
web/src/api/health.ts
web/src/api/health.test.ts

tools/deploy/package.json
tools/deploy/src/deployDir.ts    送り先の検査
tools/deploy/src/configPhp.ts    config.php の生成
tools/deploy/src/manifest.ts     マニフェストの作成と差分
tools/deploy/src/remote.ts       Remote の型と、FTPS の実装
tools/deploy/src/deploy.ts       デプロイの本体
tools/deploy/src/cli.ts          コマンドの入口
tools/deploy/test/…

scripts/deploy.sh                 手元からデプロイする
.env.deploy.example               接続情報の例
.github/workflows/ci.yml          テストだけ

docs/setup-lolipop.md            利用者が管理画面で行う作業と、接続情報の書き方
docs/journal/01-design.md, 02-deploy.md
articles/01-design.md, 02-deploy.md   （Git の管理外）
CLAUDE.md, README.md, LICENSE
```

**サーバ上の形（`dist/` も同じ形）**

```
<デプロイ先>/
  .connections-app          目印。利用者が最初に置く。デプロイは触らない
  .htaccess                 web/public/.htaccess
  index.html, assets/…      画面
  api/index.php, api/.htaccess
  _private/.htaccess        api/private.htaccess
  _private/config.php       デプロイのときに生成
  _private/src/…            api/src
  _private/vendor/…         api/vendor（--no-dev）
  _private/migrations/…     api/migrations
  _private/var/             ログ、マニフェスト。デプロイは消さない
```

`api/index.php` は、`dirname(__DIR__) . '/_private'` を公開されないフォルダとして使う。手元の Docker でも、同じ形になるようにマウントする。

---

### Task 1: リポジトリの土台と手元の環境

**Files:**
- Create: `compose.yaml`, `docker/php/Dockerfile`, `.env.dev.example`, `scripts/dev.sh`, `scripts/test.sh`, `LICENSE`, `CLAUDE.md`
- Modify: `README.md`, `.gitignore`

**Interfaces:**
- Produces:
  - 環境変数 `WEB_PORT`、`API_PORT`、`DB_PORT`、`DIST_PORT`（`.env.dev`）。値は 4each の体系 `2RNNN` に従い、順に R=3、4、5、2。
  - Compose のサービス名 `db`（MySQL 8.4）、`api`（PHP 8.3 + Apache）。
  - 手元の DB：ホスト `db`、データベース `connections`、利用者 `connections`、パスワード `connections`。テスト用のデータベース `connections_test`。
  - `api` の中のパス：`/var/www/html/api` ← `api/public`、`/var/www/html/_private/src` ← `api/src`、`/var/www/html/_private/vendor` ← `api/vendor`、`/var/www/html/_private/migrations` ← `api/migrations`、`/var/www/html/_private/.htaccess` ← `api/private.htaccess`、`/var/www/html/_private/config.php` ← `api/config.dev.php`、`/var/www/html/_private/var` ← 名前付きボリューム。
  - `scripts/test.sh`：`api`、`web`、`tools/deploy` のテストを順に実行し、どれかが失敗したら 0 以外で終わる。

- [ ] **Step 1: ブランチを作る**

Run: `git switch -c feat/foundation`

- [ ] **Step 2: ポートを `.env.dev.example` に書く**

プロジェクト番号は 408 で採番済み（2026-12-23 に、4each の台帳 `shared-skills/skills/webapp-ports/references/registry.md` に追記した）。`DIST_PORT=22408`、`WEB_PORT=23408`、`API_PORT=24408`、`DB_PORT=25408` を書く。

- [ ] **Step 3: `compose.yaml` と `docker/php/Dockerfile` を書く**

- `db`：`mysql:8.4`。文字コード utf8mb4。`127.0.0.1:${DB_PORT}:3306`。起動時に `connections_test` も作る。healthcheck を付ける。
- `api`：`php:8.3-apache` に、`pdo_mysql` の導入、`a2enmod rewrite`、`AllowOverride All`、Composer の追加。`127.0.0.1:${API_PORT}:80`。上の Interfaces のとおりにマウントする。
- タイムゾーンは `Asia/Tokyo`。

- [ ] **Step 4: `.gitignore`、`LICENSE`、`README.md`、`CLAUDE.md` を書く**

- `.gitignore` に追加：`.private-names`、`.env.dev`、`.env.staging`、`.env.production`、`.env.trial`、`node_modules/`、`api/vendor/`、`dist/`、`web/dist/`、`*.local`。既存の `/articles/` の行は残す。
- `LICENSE`：MIT。著作権者は `ytx`、年は 2026。
- `README.md`：何のアプリか、設計書への導線、手元での起動（`scripts/dev.sh`）とテスト（`scripts/test.sh`）。
- `CLAUDE.md`：設計書と計画への導線、Global Constraints の写し、`~/git/my_pve/docs/app-dev.md` には該当しない（Web だけ）こと。

- [ ] **Step 5: `scripts/dev.sh` と `scripts/test.sh` を書く**

`dev.sh` は、`.env.dev` がなければ例から作り、`docker compose --env-file .env.dev up -d --wait` を実行し、`web/` があれば `pnpm --dir web dev` を起動する。`test.sh` は、存在するものだけを実行する（この時点では何も実行せず 0 で終わる）。

- [ ] **Step 6: 起動を確かめる**

Run: `scripts/dev.sh && docker compose --env-file .env.dev exec api php -v && docker compose --env-file .env.dev exec db mysql -uconnections -pconnections -e 'select version()' connections`
Expected: PHP は `8.3.` で始まり、MySQL は `8.4.` で始まる。

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "chore: リポジトリの土台と手元の開発環境"
```

---

### Task 2: API の骨組み（設定、ルーティング、エラー、health）

**Files:**
- Create: `api/composer.json`, `api/phpunit.xml`, `api/public/index.php`, `api/public/.htaccess`, `api/private.htaccess`, `api/config.dev.php`, `api/src/Config.php`, `api/src/Http/{Request,Response,HttpError,Router}.php`, `api/src/Kernel.php`
- Test: `api/tests/ConfigTest.php`, `api/tests/Http/RequestTest.php`, `api/tests/Http/RouterTest.php`, `api/tests/KernelTest.php`
- Modify: `scripts/test.sh`

**Interfaces:**
- Produces（名前空間は `App`。PSR-4 で `App\` → `src/`）:

```php
final class Config {
    public static function load(string $path): self;      // PHP の配列を返すファイルを読む
    public function __construct(array $values);
    public function get(string $key): string|int|bool;     // 'db.host' の形。なければ \OutOfBoundsException
}
// 設定の形: ['env' => 'development'|'staging'|'production', 'app_url' => string, 'release' => string,
//           'deploy_token' => string, 'db' => ['host','port','name','user','password']]

namespace App\Http;
final class Request {
    public function __construct(
        public readonly string $method, public readonly string $path,
        public readonly array $query, public readonly array $headers, public readonly string $body);
    public static function fromGlobals(): self;
    public static function pathFromUri(string $uri): string;
    public function header(string $name): ?string;         // 大文字小文字を区別しない
    public function json(): array;                         // 壊れていれば HttpError(400, 'INVALID_JSON')
}
final class Response {
    public function __construct(public readonly int $status, public readonly array $body, public readonly array $headers = []);
    public static function json(array $body, int $status = 200): self;
    public function send(): void;
}
final class HttpError extends \RuntimeException {
    public function __construct(public readonly int $status, public readonly string $errorCode, string $message);
}
final class Router {
    public function add(string $method, string $pattern, callable $handler): void; // pattern 例 '/items/{id}'
    public function dispatch(Request $request): Response;  // handler は fn(Request, array $params): Response
}

namespace App;
final class Kernel {
    public function __construct(Config $config, \Closure $pdoFactory); // fn(): \PDO。呼ばれるまでつながない
    public function handle(Http\Request $request): Http\Response;
}
```

- エラーの応答の形：`{"error":{"code":"NOT_FOUND","message":"…"}}`。コードは `NOT_FOUND`（404）、`METHOD_NOT_ALLOWED`（405）、`INVALID_JSON`（400）、`FORBIDDEN`（403）、`INTERNAL`（500）。
- `GET /health` → 200 `{"ok":true,"db":true,"release":"<config の release>"}`。DB につながらなければ 503 `{"ok":false,"db":false,"release":"…"}`。

- [ ] **Step 1: `composer.json` と `phpunit.xml` を用意する**

`require` は `"php": ">=8.3"` だけ。`require-dev` は `phpunit/phpunit` の `^12`。`api/` 全体を `api` サービスの `/app` にもマウントし（`compose.yaml` を直す）、Composer と PHPUnit は `/app` で実行する。`docker compose --env-file .env.dev exec -T api sh -c 'cd /app && composer install'` が通ることを確かめる。`scripts/test.sh` に `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'` を足す。

- [ ] **Step 2: 失敗するテストを書く**

```php
// RequestTest
#[DataProvider('paths')] public function testPathFromUri(string $uri, string $expected): void
// ['/api/health', '/health'], ['/api/health/', '/health'], ['/api/health?x=1', '/health'],
// ['/connections.example.com/api/health', '/health'], ['/api', '/'], ['/api/', '/'],
// ['/api/items/12', '/items/12'], ['/api/a%20b', '/a b']
public function testHeaderIsCaseInsensitive(): void   // headers ['x-deploy-token' => 't'] → header('X-Deploy-Token') === 't'
public function testJsonThrows400OnBrokenBody(): void // body '{"a":' → HttpError, status 400, errorCode 'INVALID_JSON'
public function testJsonThrows400OnNonObject(): void  // body '"str"' と '' → 同上

// RouterTest
public function testMatchesParams(): void             // add('GET','/items/{id}') に GET /items/12 → params ['id' => '12']
public function testUnknownPathIs404(): void          // HttpError 404 NOT_FOUND
public function testWrongMethodIs405(): void          // HttpError 405 METHOD_NOT_ALLOWED

// ConfigTest
public function testGetNested(): void                 // get('db.host')
public function testMissingKeyThrows(): void          // \OutOfBoundsException

// KernelTest（pdoFactory は差し替える）
public function testHealthOk(): void                  // 200, ['ok'=>true,'db'=>true,'release'=>'test']
public function testHealthDbDown(): void              // pdoFactory が \PDOException → 503, ok false, db false
public function testUnknownRouteIsJson404(): void     // 404, body['error']['code'] === 'NOT_FOUND'
public function testUnhandledExceptionIs500WithoutDetails(): void
    // ルートの中で \RuntimeException('secret') → 500, code 'INTERNAL', 応答の JSON に 'secret' を含まない
```

- [ ] **Step 3: テストが失敗することを確かめる**

Run: `scripts/test.sh`
Expected: クラスがない、という理由で FAIL。

- [ ] **Step 4: 実装する**

- `pathFromUri`：クエリを落とし、URL デコードし、最初に現れる `/api` の区切り（`/api` で終わるか `/api/` を含む）までを捨て、末尾のスラッシュを落とす。空なら `/`。
- `fromGlobals`：ヘッダは `$_SERVER` の `HTTP_*` から作る（`getallheaders()` は CGI 版で使えないことがある）。名前は小文字とハイフンにそろえる。本文は `php://input`。
- `Kernel::handle`：`HttpError` はその状態で返す。それ以外の例外は `error_log` に残し、500 `INTERNAL` を返す。メッセージは固定の文にする。
- `public/index.php`：`$private = dirname(__DIR__) . '/_private'` を決め、`$private/vendor/autoload.php` を読み、`Config::load("$private/config.php")`、`Kernel`、`Request::fromGlobals()`、`send()`。冒頭で `ini_set('display_errors', '0')`、`date_default_timezone_set('Asia/Tokyo')`。
- `public/.htaccess`：

```apache
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteRule ^ index.php [L]
```

- `private.htaccess`：`Require all denied` の 1 行。
- `config.dev.php`：`env` は `development`、`app_url` は `http://localhost:23408`（Task 1 で決めた値）、`release` は `dev`、`deploy_token` は `dev-token`、`db` は Task 1 の値。

- [ ] **Step 5: テストが通ることを確かめる**

Run: `scripts/test.sh`
Expected: PASS。

- [ ] **Step 6: Apache 経由で確かめる**

Run: `curl -s -o /dev/null -w '%{http_code}\n' localhost:${API_PORT}/api/health localhost:${API_PORT}/api/nope localhost:${API_PORT}/_private/config.php localhost:${API_PORT}/_private/src/Kernel.php`
Expected: `200`、`404`、`403`、`403`。

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(api): 設定、ルーティング、エラー処理、health"
```

---

### Task 3: DB への接続とテーブルの変更

**Files:**
- Create: `api/src/Db.php`, `api/src/Migrator.php`, `api/src/Ops/OpsController.php`, `api/migrations/0001_create_app_meta.sql`
- Modify: `api/src/Kernel.php`, `api/public/index.php`
- Test: `api/tests/MigratorTest.php`, `api/tests/Ops/MigrateEndpointTest.php`, `api/tests/MigrationFilesTest.php`

**Interfaces:**
- Consumes: Task 2 の `Config`、`Kernel`、`Request`、`Response`、`HttpError`。
- Produces:

```php
namespace App;
final class Db {
    public static function connect(Config $config): \PDO;
    // utf8mb4、ERRMODE_EXCEPTION、FETCH_ASSOC、EMULATE_PREPARES false、MULTI_STATEMENTS false
}
final class MigrationError extends \RuntimeException { public readonly string $migrationFile; }
final class Migrator {
    public function __construct(\PDO $pdo, string $dir);
    public function currentVersion(): int;      // 適用済みの最大の番号。なければ 0
    public function pending(): array;           // list<string> ファイル名。番号の順
    public function run(): array;               // list<string> 今回適用したファイル名
}
```

- ファイル名は `^\d{4}_[a-z0-9_]+\.sql$`。**1 ファイルに SQL は 1 文**（PDO は、複数の文をまとめて実行すると、2 文目以降のエラーを見落とすため）。
- 管理用のテーブル `migrations(version INT PRIMARY KEY, name VARCHAR(255) NOT NULL, applied_at DATETIME NOT NULL)` は、`Migrator` が自分で作る。
- `POST /_ops/migrate`：ヘッダ `X-Deploy-Token` が設定の `deploy_token` と `hash_equals` で一致すれば、200 `{"applied":["0001_create_app_meta.sql"],"version":1}`。一致しない、または無ければ 403 `FORBIDDEN`。設定の `deploy_token` が空文字なら、常に 403。失敗したら 500 `{"error":{"code":"MIGRATION_FAILED","message":"<ファイル名>"}}`。
- `0001_create_app_meta.sql`：`app_meta(meta_key VARCHAR(64) PRIMARY KEY, meta_value TEXT NOT NULL, updated_at DATETIME NOT NULL)`、InnoDB、utf8mb4。運用の記録（最後のバックアップの時刻など）に使う。

- [ ] **Step 1: 失敗するテストを書く**

テストは `connections_test` に対して実行し、各テストの前に全テーブルを消す。`MigratorTest` は、一時フォルダに SQL ファイルを作って使う。

```php
// MigratorTest
public function testRunAppliesInOrderAndRecords(): void
    // 0002_b.sql, 0001_a.sql を置く → run() === ['0001_a.sql','0002_b.sql'], currentVersion() === 2
public function testSecondRunAppliesNothing(): void          // run() を 2 回 → 2 回目は []
public function testFailureStopsAndKeepsEarlier(): void
    // 0001 は正しい、0002 は壊れた SQL、0003 は正しい → MigrationError（migrationFile === '0002_bad.sql'）
    // currentVersion() === 1、0003 のテーブルは存在しない
public function testRerunAfterFixContinues(): void           // 上の後で 0002 を直す → run() === ['0002_bad.sql','0003_c.sql']
public function testIgnoresFilesWithBadNames(): void         // 'readme.md', '1_a.sql' は pending() に出ない
public function testDuplicateVersionThrows(): void           // 0001_a.sql と 0001_b.sql → MigrationError
public function testConcurrentRunDoesNotApplyTwice(): void
    // 別の接続で SELECT GET_LOCK('connections_migrate', 0) を取った状態で run() → MigrationError（ロックを取れない）
    // 何も適用されていない

// MigrationFilesTest（リポジトリの api/migrations を検査する）
public function testEveryFileHasValidNameAndSingleStatement(): void
    // 名前が規則に合う。コメントと末尾の ; を除いて、文の区切りの ; を含まない

// MigrateEndpointTest（Kernel を通す）
public function testRejectsMissingToken(): void              // 403 FORBIDDEN
public function testRejectsWrongToken(): void                // 403
public function testRejectsWhenConfiguredTokenIsEmpty(): void // deploy_token '' で X-Deploy-Token '' → 403
public function testAppliesWithToken(): void                 // 200, applied に '0001_create_app_meta.sql', version >= 1
public function testGetIs405(): void
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `scripts/test.sh`
Expected: FAIL。

- [ ] **Step 3: 実装する**

- `Migrator::run`：`SELECT GET_LOCK('connections_migrate', 10)` が 1 でなければ `MigrationError`。終わったら必ず `RELEASE_LOCK`。1 ファイルを実行するたびに `migrations` に記録する（DDL はトランザクションに入らないので、まとめて記録しない）。
- `Kernel`：`/health` の `db` は `SELECT 1` で判定する。`OpsController` のルートを登録する。`Kernel` に、migrations のフォルダのパスを渡す引数を足す（`__construct(Config $config, \Closure $pdoFactory, string $migrationsDir)`）。`index.php` は `"$private/migrations"` を渡す。

- [ ] **Step 4: テストが通ることを確かめる**

Run: `scripts/test.sh`
Expected: PASS。

- [ ] **Step 5: Apache 経由で確かめる**

Run: `curl -s -X POST -H 'X-Deploy-Token: dev-token' localhost:${API_PORT}/api/_ops/migrate && curl -s localhost:${API_PORT}/api/health`
Expected: 1 回目は `applied` に `0001_create_app_meta.sql`。health は `"db":true`。

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(api): DB への接続と、テーブルの変更の仕組み"
```

---

### Task 4: サーバの事実を測る API（probe と echo）

**Files:**
- Modify: `api/src/Ops/OpsController.php`, `api/src/Kernel.php`
- Test: `api/tests/Ops/ProbeEndpointTest.php`

**Interfaces:**
- Consumes: Task 3 の `OpsController` と、合言葉の検査。
- Produces:
  - `GET /_ops/probe`（`X-Deploy-Token` が必要）→ 200。キーは次のとおり。
    - `php_version`、`sapi`（`php_sapi_name()`）、`max_execution_time`、`memory_limit`、`upload_max_filesize`、`post_max_size`、`timezone`
    - `extensions`：`curl`、`openssl`、`pdo_mysql`、`mbstring`、`sodium`、`json` のそれぞれが真か偽か
    - `authorization_header_received`：リクエストに `Authorization` ヘッダが届いたか
    - `outbound_https`：`https://www.googleapis.com/oauth2/v3/certs` を 5秒の制限で取得した結果。`{"ok":true,"status":200}` か `{"ok":false,"error":"…"}`
    - `mysql_version`、`private_var_writable`（`_private/var` に書けるか）
  - `POST /_ops/echo`（`X-Deploy-Token` が必要）→ 200 `{"received_bytes":<本文の長さ>,"sha256":"<本文の sha256>"}`。WAF が本文を理由に遮るかを外から調べるために使う。

- [ ] **Step 1: 失敗するテストを書く**

```php
public function testProbeRequiresToken(): void            // 403
public function testProbeReturnsAllKeys(): void           // 上のキーがすべてある。outbound は差し替えて ok true
public function testProbeReportsOutboundFailure(): void   // 差し替えた取得が例外 → outbound_https.ok === false。全体は 200
public function testProbeDetectsAuthorizationHeader(): void // headers に authorization あり → true、なし → false
public function testEchoReturnsLengthAndHash(): void      // 本文 '{"a":"<script>"}' → received_bytes 16, sha256 が一致
public function testEchoRequiresToken(): void
```

外部への取得は、`OpsController` のコンストラクタに `\Closure $httpGet`（`fn(string $url, int $timeoutSec): int`。状態コードを返し、失敗は例外）として渡し、テストでは差し替える。

- [ ] **Step 2: 失敗を確かめ、実装し、通ることを確かめる**

Run: `scripts/test.sh`
Expected: 実装の前は FAIL、後は PASS。

実際の `httpGet` は、curl 拡張があれば curl、なければ `file_get_contents` と stream context を使う。

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "feat(api): サーバの事実を測る probe と echo"
```

---

### Task 5: 画面の骨組み

**Files:**
- Create: `web/package.json`, `web/vite.config.ts`, `web/tsconfig.json`, `web/index.html`, `web/public/.htaccess`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/api/health.ts`
- Test: `web/src/api/health.test.ts`
- Modify: `scripts/test.sh`

**Interfaces:**
- Consumes: `GET /api/health`（Task 2、3）。
- Produces:

```ts
// web/src/api/health.ts
export type Health = { ok: boolean; db: boolean; release: string };
export async function fetchHealth(fetchImpl?: typeof fetch): Promise<Health>;
// 200 でも 503 でも、本文が Health の形ならそれを返す。それ以外（通信の失敗、JSON でない本文）は
// { ok: false, db: false, release: 'unknown' } を返す
```

- 画面は 1 枚。アプリの名前「connections」、health の結果（「API: 正常 / 異常」「DB: 正常 / 異常」）、release の値を出す。
- `vite.config.ts`：開発サーバのポートは `WEB_PORT`、`/api` を `http://localhost:${API_PORT}` に中継する。値は、リポジトリの直下の `.env.dev` から読む。`base` は `./` ではなく `/`。
- `web/public/.htaccess`：

```apache
RewriteEngine On
RewriteRule ^_private(/|$) - [F,L]
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule ^ index.html [L]
```

- [ ] **Step 1: Vite のひな型を作る**

Run: `NODE_OPTIONS=--dns-result-order=ipv4first pnpm create vite web --template react-ts && NODE_OPTIONS=--dns-result-order=ipv4first pnpm --dir web add -D vitest`
ひな型の見本の画面と画像は消す。

- [ ] **Step 2: 失敗するテストを書く**

```ts
test('200 の本文を返す', …)            // {ok:true,db:true,release:'abc'} → そのまま
test('503 でも本文を返す', …)          // status 503, {ok:false,db:false,release:'abc'} → そのまま
test('通信の失敗は unknown を返す', …) // fetch が reject → {ok:false,db:false,release:'unknown'}
test('JSON でない本文は unknown を返す', …) // 本文が '<html>'（WAF の 403 の画面を想定）→ 同上
test('形が違う JSON は unknown を返す', …) // {error:{…}} → 同上
```

- [ ] **Step 3: 失敗を確かめ、実装し、通ることを確かめる**

Run: `pnpm --dir web exec vitest run`
Expected: 実装の前は FAIL、後は PASS。`scripts/test.sh` に `pnpm --dir web exec vitest run` と `pnpm --dir web exec tsc --noEmit` を足す。

- [ ] **Step 4: 手元で画面を確かめる**

Run: `scripts/dev.sh` の後、`curl -s localhost:${WEB_PORT}/api/health`
Expected: `"ok":true`。この機械には画面がないので、見た目は `cc1-display run` で Playwright の画面を撮って確かめるか、利用者に見てもらう。

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(web): 画面の骨組みと health の表示"
```

---

### Task 6: `dist/` の組み立てと、外からの確認

**Files:**
- Create: `scripts/build-dist.sh`, `scripts/smoke.sh`
- Modify: `compose.yaml`（`dist` サービスを足す）, `scripts/test.sh`

**Interfaces:**
- Consumes: Task 2〜5 の成果物。
- Produces:
  - `scripts/build-dist.sh`：`dist/` を消して作り直す。中身は「サーバ上の形」のとおり。`_private/config.php` と `.connections-app` と `_private/var/` は**含めない**。PHP のライブラリは `composer install --no-dev --optimize-autoloader` で入れ直したものを使う（実行は Docker の中）。
  - Compose のサービス `dist`（profile `dist`）：`api` と同じイメージで、`./dist` を `/var/www/html` に読み取り専用でマウントし、`api/config.dev.php` を `/var/www/html/_private/config.php` に、名前付きボリュームを `/var/www/html/_private/var` にマウントする。`127.0.0.1:${DIST_PORT}:80`。
  - `scripts/smoke.sh <ベース URL> [合言葉]`：次を確かめ、ひとつでも違えば、どれが違ったかを出して 0 以外で終わる。出力にベース URL を含めない。

| 確認 | 期待 |
|---|---|
| `GET /` | 200、本文に `<div id="root">` |
| `GET /api/health` | 200、`"ok":true`、`"db":true` |
| `GET /api/nope` | 404、`"code":"NOT_FOUND"` |
| `GET /some/spa/path` | 200、本文に `<div id="root">` |
| `GET /_private/config.php` | 403 か 404 |
| `GET /_private/src/Kernel.php` | 403 か 404 |
| `GET /_private/var/` | 403 か 404 |
| `GET /_private/vendor/autoload.php` | 403 か 404 |
| `GET /api/_ops/probe`（合言葉なし） | 403 |
| `POST /api/_ops/echo`（合言葉あり、本文は下の 3 種） | 3 回とも 200、`received_bytes` が送った長さと一致 |

  echo の本文：`{"name":"Dock"}`、`{"url":"https://example.com/a?b=1&c=<script>alert(1)</script>"}`、`{"note":"select * from users where 1=1; drop table x"}`。合言葉を渡さなければ、最後の行は飛ばす。

- [ ] **Step 1: `scripts/smoke.sh` を書き、いまは失敗することを確かめる**

Run: `scripts/smoke.sh http://localhost:${DIST_PORT} dev-token`
Expected: つながらないので FAIL。

- [ ] **Step 2: `scripts/build-dist.sh` と `dist` サービスを書く**

- [ ] **Step 3: 組み立てて、確認が通ることを確かめる**

Run: `scripts/build-dist.sh && docker compose --env-file .env.dev --profile dist up -d --wait dist && curl -s -X POST -H 'X-Deploy-Token: dev-token' localhost:${DIST_PORT}/api/_ops/migrate && scripts/smoke.sh http://localhost:${DIST_PORT} dev-token`
Expected: すべて OK。`find dist -name 'config.php' -o -name '.connections-app' | wc -l` は `0`。`ls dist/_private/vendor/phpunit 2>/dev/null` は何も出ない。

- [ ] **Step 4: `scripts/test.sh` に、組み立てと smoke を足す**

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "build: dist の組み立てと、外からの確認"
```

---

### Task 7: デプロイ用の道具

**Files:**
- Create: `tools/deploy/package.json`, `tools/deploy/tsconfig.json`, `tools/deploy/src/{deployDir,configPhp,manifest,remote,deploy,cli}.ts`
- Test: `tools/deploy/test/{deployDir,configPhp,manifest,deploy}.test.ts`, `tools/deploy/test/ftp.integration.test.ts`
- Modify: `scripts/test.sh`, `compose.yaml`（テスト用の FTP サーバ）

**Interfaces:**
- Consumes: Task 6 の `dist/`。
- Produces:

```ts
// deployDir.ts
export class DeployDirError extends Error {}
export function validateDeployDir(dir: string): string;
// 末尾の / を落とした値を返す。^(web/)?[a-z0-9-]+(\.[a-z0-9-]+)+$ に合わなければ DeployDirError

// configPhp.ts
export type ConfigValues = {
  env: 'staging' | 'production'; appUrl: string; release: string; deployToken: string;
  db: { host: string; port: number; name: string; user: string; password: string };
};
export function renderConfigPhp(v: ConfigValues): string;   // '<?php return [...];' の形
// deployToken が 32 文字未満なら Error

// manifest.ts
export type Manifest = { version: 1; files: Record<string, string> };  // 相対パス → sha256
export async function buildManifest(distDir: string): Promise<Manifest>;
export type SyncPlan = { upload: string[]; remove: string[] };
export function planSync(prev: Manifest | null, next: Manifest): SyncPlan;

// remote.ts
export interface Remote {
  read(path: string): Promise<Buffer | null>;     // なければ null
  write(path: string, data: Buffer): Promise<void>; // 親のフォルダは自動で作る
  remove(path: string): Promise<void>;            // なくてもエラーにしない
  close(): Promise<void>;
}
export async function connectFtps(o: { host: string; user: string; password: string; baseDir: string; secure: boolean }): Promise<Remote>;
// パスはすべて baseDir からの相対。'..' を含むパスと絶対パスは Error

// deploy.ts
export const MARKER_FILE = '.connections-app';
export const MARKER_PREFIX = 'connections-app';
export const MANIFEST_PATH = '_private/var/deploy-manifest.json';
export const PROTECTED = ['.connections-app', '_private/var/'];
export class MarkerMissingError extends Error {}
export async function deploy(o: { distDir: string; remote: Remote; log: (line: string) => void }): Promise<SyncPlan>;
```

- `cli.ts` のコマンド：
  - `render-config`：環境変数 `APP_ENV`、`APP_URL`、`RELEASE`、`DEPLOY_TOKEN`、`DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD` を読み、`dist/_private/config.php` に書く。
  - `deploy`：環境変数 `FTP_HOST`、`FTP_USER`、`FTP_PASSWORD`、`DEPLOY_DIR` を読み、`validateDeployDir`、`connectFtps`（`secure: true`）、`deploy` を順に行う。
  - `dry-run`：`deploy` と同じ検査と差分の計算を行い、送る件数と消す件数だけを出す。何も変えない。
- `deploy` の動き：
  1. 目印を読む。なければ、または `MARKER_PREFIX` で始まらなければ `MarkerMissingError`。何も送らない。
  2. リモートのマニフェストを読む。なければ `null`（初回）。壊れていれば Error で止まる。
  3. `buildManifest` と `planSync`。`PROTECTED` に当たるパスが `dist/` にあれば Error。
  4. 送る順は、`_private/` の下、`api/` の下、そのほか、最後に `index.html`。
  5. 1 ファイル送るたびに、手元のマニフェストの写しに記録する。途中で失敗したら、**そこまでに送れた分を反映したマニフェスト**を書いてから、エラーで終わる。
  6. すべて送れたら、`remove` のファイルを消す。`PROTECTED` に当たるものは消さない。
  7. 新しいマニフェストを書く。
- `log` に渡すのは、相対パスと件数だけ。

- [ ] **Step 1: 失敗するテストを書く**

```ts
// deployDir.test.ts
test.each(['', '/', '.', '..', 'web', 'web/', '/web/a.example.com', '../a.example.com',
  'a.example.com/..', 'a.example.com/sub', 'A.example.com', 'web/web/a.example.com', 'localhost', ' a.example.com'])
  ('%j は拒否する', …)                                   // DeployDirError
test.each([['connections.example.com', 'connections.example.com'], ['web/connections.example.com', 'web/connections.example.com'],
  ['connections.example.com/', 'connections.example.com']])('%j は受け付ける', …)

// configPhp.test.ts  ※ 生成した文字列を Docker の php で実行し、json_encode した結果と比べる
test.each(["p'ass", 'p\\ass', 'p$ass', 'p"ass', 'p\nass', "'); system('id'); //", 'パスワード', '<?php'])
  ('パスワード %j がそのまま読める', …)
test('短い合言葉は拒否する', …)                           // deployToken 31 文字 → Error
test('設定の形が Config の期待どおり', …)                 // env, app_url, release, deploy_token, db.host, db.port(数値), db.name, db.user, db.password

// manifest.test.ts
test('初回は全部を送り、何も消さない', …)                 // prev null
test('変わったものと増えたものだけを送る', …)
test('なくなったものを消す', …)
test('変わっていなければ何もしない', …)
test('buildManifest は相対パスを / 区切りで返し、隠しファイルも含む', …)  // .htaccess を含む

// deploy.test.ts（Remote はメモリ上の偽物。write の回数で失敗させられる）
test('目印がなければ何も書かない', …)                     // MarkerMissingError、write と remove は 0 回
test('目印の中身が違えば何も書かない', …)                 // 中身 'other' → 同上
test('初回は全部を送り、マニフェストを書く', …)
test('2 回目は変わった分だけ送り、なくなった分を消す', …)
test('_private/var/ と目印は消さない', …)
    // 前回のマニフェストに '_private/var/x.log' と '.connections-app' が紛れていても remove しない
test('dist に _private/var/ のファイルがあれば止まる', …)
test('途中で失敗したら、送れた分だけを記録する', …)
    // 3 件目の write で失敗 → 例外。リモートのマニフェストには 2 件だけ。remove は 0 回
test('失敗の後でやり直すと、最後は dist と同じになる', …)
test('index.html は最後に送る', …)                       // write の順を記録して確かめる
test('壊れたマニフェストでは止まる', …)                   // 'not json' → Error、write 0 回
test('log にホスト名やフォルダ名が出ない', …)             // log の全行が、相対パスか件数だけ

// ftp.integration.test.ts（Docker の FTP サーバに対して。secure: false）
test('目印を置いたフォルダに 2 回デプロイし、隣のフォルダが変わらない', …)
    // サーバに other-site/index.html と a.example.com/.connections-app を置く
    // deploy を 2 回（2 回目は 1 ファイル削除、1 ファイル変更）→ a.example.com は dist と一致、other-site/index.html は元のまま
test('baseDir の外を指すパスは拒否する', …)               // remote.write('../other-site/x') → Error
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `pnpm --dir tools/deploy exec vitest run`
Expected: FAIL。

- [ ] **Step 3: 実装する**

- 依存は `basic-ftp`（実行時）と、`vitest`、`typescript`、`tsx`（開発用）。
- `renderConfigPhp`：文字列は PHP の単一引用符の文字列にし、`\` と `'` だけを逃がす。改行はそのまま入れる。
- `connectFtps`：`basic-ftp` の Explicit TLS、パッシブモード。接続したら `baseDir` に移動し、以降は相対パスだけを使う。
- テスト用の FTP サーバは、Compose の profile `ftp-test` に足す。イメージは、利用者とパスワードとホームのフォルダを環境変数で指定できるものを選ぶ。ポートは Compose のネットワークの中だけで使い、ホストに公開しない（テストは `api` と同じネットワークのコンテナの中で実行する）。

- [ ] **Step 4: テストが通ることを確かめる**

Run: `scripts/test.sh`
Expected: PASS。`scripts/test.sh` に `tools/deploy` のテストを足してある。

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(deploy): 差分だけを安全に送るデプロイ用の道具"
```

---

### Task 8: デプロイのコマンド、テスト用のワークフロー、利用者の作業の手引き

**Files:**
- Create: `scripts/deploy.sh`, `.env.deploy.example`, `.github/workflows/ci.yml`, `docs/setup-lolipop.md`

**Interfaces:**
- Consumes: `scripts/test.sh`、`scripts/build-dist.sh`、`scripts/smoke.sh`、`tools/deploy` の `render-config`、`dry-run`、`deploy`。
- Produces:
  - `scripts/deploy.sh <staging|production|trial> [--yes]`
  - 接続情報のファイル `.env.<環境>`。キーは `FTP_HOST`、`FTP_USER`、`FTP_PASSWORD`、`DEPLOY_DIR`、`APP_URL`、`DEPLOY_TOKEN`、`DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD` の 11 個。`.env.deploy.example` は、同じキーと、`connections.example.com` などの例の値を持つ。

**`scripts/deploy.sh` の動き**

1. 引数が `staging`、`production`、`trial` のどれでもなければ、使い方を出して終わる。
2. `.env.<環境>` がなければ、`.env.deploy.example` を写して作るように案内して終わる。ファイルの権限が 600 でなければ、直すように案内して終わる。
3. `git status --porcelain` が空でなければ終わる。`production` のときは、ブランチが main で、`origin/main` と同じコミットでなければ終わる。
4. `scripts/test.sh`。
5. `scripts/build-dist.sh`。
6. `render-config`（`APP_ENV` は、`production` なら `production`、それ以外は `staging`。`RELEASE` はコミットの SHA）。
7. `dry-run`。送る件数と消す件数を出す。
8. `production` のときは、「本番に、送る N 件、消す M 件。続けますか」と尋ね、`yes` と入力されなければ終わる。`--yes` はこの確認を省くが、`production` では `--yes` を受け付けない。
9. `deploy`。
10. `POST $APP_URL/api/_ops/migrate`。状態が 200 でなければ失敗。適用したファイル名を出す。
11. `scripts/smoke.sh "$APP_URL" "$DEPLOY_TOKEN"`。
12. `GET /api/health` の `release` が、コミットの SHA と一致することを確かめる。
13. 最後に「<環境> に <SHA の先頭 7 文字> を出しました」と出す。URL は出さない。

- 途中のどこで失敗しても、そこで止まり、0 以外で終わる。
- 接続情報は、子のプロセスに環境変数として渡す。コマンドの引数には載せない（プロセスの一覧から見えないようにするため）。

**`ci.yml`**

- きっかけ：`pull_request` と `push`。
- 権限：`contents: read`。Secrets は使わない。
- ジョブ：
  - `api`：PHP 8.3、8.4、8.5 のそれぞれで、MySQL 8.4 のサービスを使って PHPUnit を実行する。
  - `web`：`tsc --noEmit` と Vitest。
  - `deploy-tool`：Vitest（FTP の結合テストを含む）。
  - `dist`：`scripts/build-dist.sh` と `scripts/smoke.sh`。

**`docs/setup-lolipop.md`**（利用者が行う作業。ドメイン名などの実際の値は書かず、「管理画面のどこで何をするか」を書く）

1. サブドメインを作る。公開フォルダは、サブドメインと同じ名前にする。
2. 無料の独自 SSL を設定する。
3. PHP を、モジュール版にする。
4. データベースを作る。ホスト名、データベース名、利用者名、パスワードを控える。
5. ロリポップ！FTP で、フォルダに `.connections-app` を作る。中身は `connections-app` の 1 行。
6. `openssl rand -hex 32` で、合言葉を作る。
7. `.env.deploy.example` を `.env.<環境>` に写し、値を書き、`chmod 600` する。
8. `DEPLOY_DIR` の決め方：FTP でつないだ直後に見えるフォルダからの相対パス。
9. `.private-names` に、リポジトリに入れてはいけない文字列を書く。
10. WAF が API を遮ったときの対処（ログの見方、`.htaccess` への除外の書き方）。

- [ ] **Step 1: `scripts/deploy.sh` を書き、止まるべきところで止まることを確かめる**

Run（順に）:
- `scripts/deploy.sh; echo "exit=$?"` → 使い方が出て、`exit` は 0 以外。
- `scripts/deploy.sh nope; echo "exit=$?"` → 同上。
- `scripts/deploy.sh staging; echo "exit=$?"`（`.env.staging` がない状態）→ 案内が出て、0 以外。
- `touch x.tmp && cp .env.deploy.example .env.trial && chmod 600 .env.trial && scripts/deploy.sh trial; echo "exit=$?"; rm x.tmp .env.trial` → 作業中の変更がある、と出て、0 以外。
- `scripts/deploy.sh production --yes; echo "exit=$?"` → `--yes` は使えない、と出て、0 以外。

- [ ] **Step 2: 手元の FTP サーバと `dist` サービスに対して、通しで確かめる**

Task 7 のテスト用の FTP サーバを起動し、`.env.trial` を、その FTP サーバと `http://localhost:${DIST_PORT}` に向けて作る。`tools/deploy/src/cli.ts` に、テストのときだけ FTPS を使わない設定を足す。環境変数 `FTP_INSECURE=1` があり、かつ `APP_URL` が `http://localhost` で始まるときだけ `secure: false` にする。それ以外で `FTP_INSECURE` があれば、エラーで止まる。この判定のテストを `tools/deploy/test/cli.test.ts` に書く。
Run: `scripts/deploy.sh trial --yes`
Expected: 13 の文まで進み、0 で終わる。もう一度実行すると、「送る 1 件、消す 0 件」（`config.php` の `release` は同じなので 0 件でもよい）で 0 で終わる。終わったら `.env.trial` を消す。

- [ ] **Step 3: `ci.yml` と手引きを書き、ワークフローの書式を確かめる**

Run: `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
Expected: 指摘が 0 件。

- [ ] **Step 4: 【利用者】`.private-names` を書いてもらい、実際の名前が入っていないことを確かめる**

Run: `test -s .private-names && git grep -nFf .private-names ; echo "exit=$?"`
Expected: 何も出ず、`exit=1`。`.private-names` が空か無ければ、先に進まない。

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(deploy): 手元からのデプロイのコマンド、テスト用のワークフロー、手引き"
```

---

### Task 9: 確認用の環境への最初のデプロイと、事実の実測

この Task は、利用者と一緒に進める。利用者の操作と承認が要る箇所を **【利用者】** と書く。エージェントは、`.env.*` の中身を表示しない。

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（9.2 節の「未確認」を、実測した結果に置き換える）
- Modify: `docs/setup-lolipop.md`（実際に必要だった手順に直す）
- Create: `scripts/probe.sh`

- [ ] **Step 1: 【利用者】`docs/setup-lolipop.md` の 1〜9 を、確認用の環境について行う**

`DEPLOY_DIR` は、ロリポップ！FTP か FTP のソフトで、目印を置いたフォルダが、最初に見える場所からどう見えるか（`<フォルダ名>` か `web/<フォルダ名>` か）を見て決める。

- [ ] **Step 2: 【利用者の承認】ブランチを push し、`ci.yml` が通ることを確かめる**

- [ ] **Step 3: 【利用者の承認】確認用の環境へ、最初のデプロイを行う**

Run: `scripts/deploy.sh staging`
Expected: `dry-run` の出力は「送る N 件、消す 0 件」。最後の文まで進む。

失敗したときの見方：
- 目印がない、と出る → `DEPLOY_DIR` が違う。【利用者】に Step 1 の見え方を確かめてもらう。値を推測して変えない。
- FTPS でつながらない → 結果を記録し、【利用者】と対処を決める（勝手に暗号化なしの FTP へ切り替えない）。
- smoke の `_private/` の確認が 200 → `.htaccess` が効いていない。すぐに【利用者】に伝え、`_private/config.php` を消してもらう。
- echo が 403 → WAF。【利用者】に管理画面のログで規則の名前を調べてもらい、`web/public/.htaccess` に `SiteGuard_User_ExcludeSig <名前>` を足す。

- [ ] **Step 4: 【利用者】同じ契約のほかのサイトが変わっていないことを確かめる**

- [ ] **Step 5: probe を呼び、結果を記録する**

`scripts/probe.sh <環境>` を書く。`.env.<環境>` を読み、`GET /api/_ops/probe` を呼び、応答の JSON だけを出す（URL と合言葉は出さない）。
Run: `scripts/probe.sh staging`
Expected: Task 4 のキーがすべて出る。

- [ ] **Step 6: 【利用者】初期ドメイン経由の見え方を確かめる**

`https://<初期ドメイン>/<フォルダ名>/_private/config.php` と `https://<初期ドメイン>/<フォルダ名>/api/health` の状態コードを確かめてもらう。
Expected: 前者は 403 か 404。後者は、200 でも 404 でもよい（結果を記録する）。

- [ ] **Step 7: 【利用者】PHP を CGI 版に切り替えて、同じ確認を行う**

確認用のサブドメインの PHP を CGI 版に変えてもらう（反映に 5〜10分）。`scripts/smoke.sh` と `scripts/probe.sh staging` をもう一度行い、結果を記録する。終わったら、モジュール版に戻してもらう。
Expected: smoke はすべて通る。probe の `sapi` が変わる。

- [ ] **Step 8: 設計書の 9.2 節を、実測した結果で更新する**

置き換える項目：外部への HTTPS の通信、実行時間とメモリの上限、`~/web` より上に置けるか（FTP で見える範囲）、初期ドメイン経由の見え方、WAF の初期状態と除外した規則、CGI 版での動作。

- [ ] **Step 9: 【利用者の承認】main にマージし、本番へデプロイする**

【利用者】が、本番について手引きの 1〜8 を行う。main にマージして push した後、`scripts/deploy.sh production` を実行する。確認の問いには、【利用者】が答える。
Expected: 最後の文まで進む。

- [ ] **Step 10: Commit**

```bash
git add -A && git commit -m "docs: ロリポップで実測した事実を設計書に反映"
```

---

### Task 10: 記録と、記事の下書き

**Files:**
- Create: `docs/journal/01-design.md`, `docs/journal/02-deploy.md`
- Create（Git の管理外）: `articles/01-design.md`, `articles/02-deploy.md`

- 記録（`docs/journal/`）に書くこと：決めたことと理由、詰まった点と解決、実測した事実、ライトにない機能を使っていないことの確認（SSH を使っていない、cron は 0個）。実際のドメイン名、ホスト名、アカウント名は書かない。
- 下書き（`articles/`）に書くこと：note 向けの本文。読者が同じことを自分の契約でできるように、手順と、つまずく点を書く。利用者が自分の言葉に直す前提。
  - 01：何を作るか。なぜ月 330円のプランか。SSH がないと何が変わるか。全体の構成。
  - 02：手元の環境。`dist/` という考え方。手元からコマンド 1 つで行う FTPS でのデプロイと、なぜ GitHub Actions を使わなかったか。ほかのサイトを壊さないための 4 つの安全策。テーブルの変更を HTTPS で行う方法。実測してわかったこと。

- [ ] **Step 1: 4 つの文書を書く**

- [ ] **Step 2: 公開される側に、実際の名前が入っていないことを確かめる**

Run: `git add -N docs/journal && test -s .private-names && git grep -nFf .private-names ; echo "exit=$?"`
Expected: 何も出ず、`exit=1`。

- [ ] **Step 3: `articles/` がコミットに入らないことを確かめる**

Run: `git status --porcelain articles/ | wc -l`
Expected: `0`。

- [ ] **Step 4: Commit**

```bash
git add docs/journal && git commit -m "docs: 区切り 1 と 2 の記録"
```

---

## この計画の後

Task 9 で実測した事実をもとに、次の計画を書く。順番は設計書の 7 章のとおり。

- 区切り 3：Google ログイン
- 区切り 4：機器の定義と取り込み
- 区切り 5：結線図
- 区切り 6：配置図とケーブルの長さ
- 区切り 7：PWA と公開リンク
- 区切り 8：運用（バックアップ、エラーの報告、system-support、ライトのお試しでの通しの確認）
