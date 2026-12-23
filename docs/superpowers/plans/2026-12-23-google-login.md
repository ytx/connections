# Google ログイン（区切り 3）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Google アカウントでログインし、ログアウトし、退会できるようにする。会員登録の画面は作らない。

**Architecture:** 画面は Google Identity Services のボタンで ID トークンを受け取り、同じドメインの API に送る。API は、Google の公開鍵で署名を検証し、利用者を `users` に作り、`sessions` に 1 行を足して、その合言葉を Cookie で返す。書き込みのリクエストは、独自のヘッダと Origin で、別サイトからのものを断る。API は、設定した URL と違うホスト名で呼ばれたら断る。

**Tech Stack:** PHP 8.3〜8.5（素の PHP）、`firebase/php-jwt` ^7.3（実行時のライブラリは、これ 1 個）、MySQL 8.4、React 19 + TypeScript + Vite、Vitest、PHPUnit 12、Playwright（Docker の中で実行）。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`（6.5 ログイン、6.6 データ、5.11 退会、3 章の「テスト用の代替のログイン」、9.3 実測）

## 設計書からの変更と、私の判断

実装の前に、Task 1 の最初の手順で、設計書の 6.5 節と 6.6 節をこのとおりに直す。

- **セッションは、PHP の組み込みのセッションではなく、`sessions` テーブルに持つ。** 組み込みのセッションは、保存先と掃除の周期が php.ini で決まる。このアプリは php.ini に頼らない。CGI 版とモジュール版で同じに動かすため、テーブルと自前の Cookie にする。
- **ログインできるメールアドレスを、設定で絞れるようにする**（`auth.allowed_emails`。空なら誰でも）。利用規約とプライバシーポリシーは区切り 8 で用意するので、それまで、本番は持ち主のアドレスだけにしておく。
- **API は、設定した URL のホスト名と違う名前で呼ばれたら断る**（9.3 節で決めたこと）。
- **退会は、この区切りで入れる。** いまは `users` と `sessions` しか消すものがない。後の区切りのテーブルは、`users` への外部キーに `ON DELETE CASCADE` を付ける。
- 回数制限、管理者、利用者の停止の操作画面は、この区切りでは作らない。`users.suspended_at` の列と、「停止された利用者はログインできない」という判定だけを入れる。

## Global Constraints

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron を使わない（この計画では 0 個）。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。
- PHP の設定を `.htaccess`（`php_value`、`php_flag`）や php.ini に書かない。PHP の組み込みのセッション（`session_start`）を使わない。
- API の認証に `Authorization` ヘッダを使わない。ログインは Cookie、デプロイ用の合言葉は `X-Deploy-Token`。
- 1 回のリクエストは、30 秒と 128M に収まる（CGI 版の初期値）。
- Composer で入れる実行時のライブラリは、`firebase/php-jwt` の 1 個だけ。開発用は PHPUnit だけ。
- テーブルの変更は、`api/migrations/` の番号付きの SQL。1 ファイルに 1 文。名前は `^\d{4}_[a-z0-9_]+\.sql$`。
- 応答の誤りの形は `{"error":{"code":"…","message":"…"}}`。メッセージは日本語。
- ID トークン、セッションの合言葉、メールアドレス、名前を、ログに書かない。エラーの応答にも入れない。
- 代替のログイン（`/api/auth/dev-login`）は、設定の `env` が `development` か `test` のときだけ、経路として存在する。それ以外では 404。
- 秘密の値、実際のドメイン名、ホスト名、アカウント名、メールアドレス、Google のクライアント ID を、リポジトリのファイルに書かない。例には `connections.example.com` と `user@example.com` を使う。
- 接続情報は `.env.staging` と `.env.production`（Git の管理外）。エージェントは、これらと `.private-names` の中身を表示しない、会話に書かない。
- デプロイ用の道具とスクリプトは、URL、ホスト名、フォルダ名、合言葉、メールアドレスを出力しない。
- 本番へのデプロイは、利用者が端末で実行する。
- Docker の中で作るファイルの持ち主を root にしない（`--user "$(id -u):$(id -g)"`）。
- 文書、コメント、コミットの文は日本語。コミットは `feat/google-login` ブランチに行う。main へのマージと push は、利用者の指示を受けてから。
- `articles/` は Git の管理外。

## Review Focus

1. **にせの ID トークン**：宛先（aud）が別のクライアント、発行者が Google でない、期限切れ、`alg: none`、公開鍵を共有鍵として使った HS256、署名の改ざん。どれも 401 `INVALID_CREDENTIAL` で、利用者もセッションも作られない。→ Task 3、Task 4
2. **鍵の入れ替えと、取得の失敗**：手元に無い鍵の番号（kid）なら 1 回だけ取り直す。短い間に何度も取り直さない。取得に失敗しても、手元に鍵が残っていればそれを使う。何も無ければ 503 `LOGIN_UNAVAILABLE`。→ Task 3
3. **別サイトからの書き込みと、別のホスト名**：独自のヘッダのない POST、Origin が違う POST、Host が違うリクエスト。→ Task 1
4. **古い Cookie**：期限切れ、ログアウト済み、退会済み、停止された利用者のセッション。どれも「ログインしていない」として扱い、誤りにしない（`GET /api/me` は 200 で `user: null`）。→ Task 2、Task 4
5. **本番に、代替のログインが残る**：`env` が `staging` と `production` では、`/api/auth/dev-login` が 404。本番のビルドの画面に、代替のログインの部品が含まれない。→ Task 4、Task 5、Task 6

---

### Task 1: リクエストの門番（ホスト名、別サイトからの書き込み、Cookie）

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（6.5、6.6 を、上の「設計書からの変更」のとおりに直す）
- Modify: `api/src/Http/Request.php`, `api/src/Http/Response.php`, `api/src/Kernel.php`
- Create: `api/src/Http/Guard.php`
- Test: `api/tests/Http/GuardTest.php`, `api/tests/Http/RequestTest.php`, `api/tests/Http/ResponseTest.php`, `api/tests/KernelTest.php`
- Modify: `scripts/smoke.sh`

**Interfaces:**
- Consumes: `App\Config::get('app_url')`、`App\Http\HttpError(int $status, string $errorCode, string $message)`
- Produces:
  - `Request::__construct(string $method, string $path, array $query, array $headers, string $body, array $cookies = [])`、`Request::cookie(string $name): ?string`。`fromGlobals()` は `$_COOKIE` を渡す。
  - `Response::withCookie(string $name, string $value, int $maxAge, bool $secure): self`（新しい Response を返す。属性は `Path=/; HttpOnly; SameSite=Lax`、`$secure` なら `Secure`。`$maxAge` が 0 なら、消す Cookie）。`Response::$cookies` は `list<string>`（`Set-Cookie` の値）。`send()` が、それぞれを `header('Set-Cookie: …', false)` で送る。
  - `App\Http\Guard::check(Request $request, string $appUrl): void`。通らなければ `HttpError` を投げる。
  - 定数 `Guard::WRITE_HEADER = 'X-Connections-Request'`（値は `1`）。

**決まり（Guard）:**
- `Host` ヘッダのホスト名（ポートを除く。小文字）が、`app_url` のホスト名と違う、または `Host` が無い → 421 `WRONG_HOST`。
- メソッドが POST、PUT、PATCH、DELETE で、パスが `/_ops/` で始まらないとき：
  - `X-Connections-Request: 1` が無い → 403 `CSRF`。
  - `Origin` ヘッダがあり、そのホスト名が `app_url` のホスト名と違う、または URL として読めない → 403 `CSRF`。`Origin` が無いのは通す。
- `Kernel::handle()` は、413 の判定の前に `Guard::check` を呼ぶ。
- 413 の判定は、`Content-Type` が `multipart/` で始まるときは行わない（PHP が本文を先に読むため、長さが合わない）。

- [ ] **Step 1: 設計書の 6.5 と 6.6 を直す**（6.5 の 5 を「`sessions` テーブルに 1 行を足し、合言葉を Cookie で返す」に。6.6 の表に `sessions` を足す。6.5 に、ホスト名の検査と、ログインできるアドレスの絞り込みを足す）

- [ ] **Step 2: 失敗するテストを書く**

`GuardTest`（`app_url` は `https://connections.example.com`）:

| テスト | リクエスト | 期待 |
|---|---|---|
| `testSameHostPasses` | GET、Host `connections.example.com` | 例外なし |
| `testHostWithPortPasses` | GET、Host `connections.example.com:443` | 例外なし |
| `testHostIsCaseInsensitive` | GET、Host `Connections.Example.COM` | 例外なし |
| `testOtherHostIs421` | GET、Host `other.example.net` | 421 `WRONG_HOST` |
| `testMissingHostIs421` | GET、Host なし | 421 `WRONG_HOST` |
| `testSuffixHostIs421` | GET、Host `connections.example.com.evil.example` | 421 |
| `testPostWithoutHeaderIs403` | POST `/auth/logout`、ヘッダなし | 403 `CSRF` |
| `testPostWithHeaderPasses` | POST、`X-Connections-Request: 1`、Origin なし | 例外なし |
| `testPostWithWrongHeaderValueIs403` | POST、`X-Connections-Request: 0` | 403 |
| `testPostWithOtherOriginIs403` | POST、ヘッダあり、Origin `https://evil.example` | 403 `CSRF` |
| `testPostWithSameOriginPasses` | POST、ヘッダあり、Origin `https://connections.example.com` | 例外なし |
| `testPostWithNullOriginIs403` | POST、ヘッダあり、Origin `null` | 403 |
| `testDeleteNeedsHeader` | DELETE `/me`、ヘッダなし | 403 |
| `testOpsPathSkipsWriteCheck` | POST `/_ops/migrate`、ヘッダなし | 例外なし |
| `testOpsPathStillChecksHost` | POST `/_ops/migrate`、Host `other.example.net` | 421 |
| `testLocalhostAnyPort` | `app_url` が `http://localhost:23408`、Host `localhost:22408` | 例外なし |

`RequestTest`: `cookie('a')` が値を返す、無ければ null。`ResponseTest`: `withCookie('s','v',60,true)` の値が `s=v; Max-Age=60; Path=/; HttpOnly; SameSite=Lax; Secure` であること、`$secure` が false なら `Secure` が無いこと、元の Response は変わらないこと、`$maxAge` 0 で `Max-Age=0`。`KernelTest`: Host の違う GET `/health` が 421。`Content-Type: multipart/form-data; boundary=x`、`Content-Length: 100`、本文が空の POST（ヘッダあり）が 413 にならない（404 になる）。

既存のテストで `Request` を作っているところは、`Host` ヘッダを足す（`TestDb::config()` の `app_url` のホスト名に合わせる）。

- [ ] **Step 3: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "Guard|Request|Response|Kernel"'`
Expected: FAIL（`Guard` が無い、`cookie` が無い）

- [ ] **Step 4: 実装する**（Cookie の値に `;`、空白、制御文字があれば `InvalidArgumentException`）

- [ ] **Step 5: 通ることを確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

- [ ] **Step 6: smoke に足す**

`scripts/smoke.sh` に 2 行: `POST /api/nope`（ヘッダなし）が 403 で本文に `"code":"CSRF"`。`Host` を `other.example.net` にした `GET /api/health`（curl の `-H 'Host: other.example.net'`）が、421 か、アプリに届かない 4xx（サーバの手前で別のサイトに振り分けられるため。200 でなければよい）。

Run: `scripts/test.sh`
Expected: exit 0

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(api): ホスト名と、別サイトからの書き込みを断る。Cookie を扱う"
```

---

### Task 2: 利用者とセッションのテーブル

**Files:**
- Create: `api/migrations/0002_create_users.sql`, `api/migrations/0003_create_sessions.sql`
- Create: `api/src/Auth/Users.php`, `api/src/Auth/Sessions.php`
- Test: `api/tests/Auth/UsersTest.php`, `api/tests/Auth/SessionsTest.php`

**テーブル:**

```sql
CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  google_sub VARCHAR(255) NOT NULL,
  email VARCHAR(320) NOT NULL,
  name VARCHAR(255) NOT NULL,
  picture_url VARCHAR(2048) NULL,
  suspended_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  last_login_at DATETIME NOT NULL,
  UNIQUE KEY uq_users_google_sub (google_sub)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
```

```sql
CREATE TABLE sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  token_hash BINARY(32) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY ix_sessions_expires_at (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
```

**Interfaces:**
- Consumes: `\PDO`（`Tests\TestDb::connect()`、`TestDb::dropAll()`、`App\Migrator`）
- Produces:
  - 型 `User = array{id:int, email:string, name:string, picture_url:?string, suspended:bool}`
  - `App\Auth\Users::__construct(\PDO $pdo, \Closure $clock)`（`$clock` は `\DateTimeImmutable` を返す）
  - `Users::upsertFromGoogle(string $sub, string $email, string $name, ?string $pictureUrl): array`（User を返す。あれば email、name、picture_url、last_login_at を更新。`suspended_at` は変えない）
  - `Users::delete(int $id): void`
  - `App\Auth\Sessions::__construct(\PDO $pdo, \Closure $clock)`、定数 `Sessions::TTL_SECONDS = 2592000`（30 日）
  - `Sessions::create(int $userId): string`（合言葉。`bin2hex(random_bytes(32))`。テーブルには `hash('sha256', $token, true)` だけを入れる。あわせて、期限切れの行を消す）
  - `Sessions::findUser(string $token): ?array`（User か null。期限切れ、存在しない、形が 64 文字の 16 進でない → null。停止された利用者 → null）
  - `Sessions::delete(string $token): void`（無くても誤りにしない）

- [ ] **Step 1: 失敗するテストを書く**（`setUp` で `TestDb::dropAll` の後、`Migrator` で全部を適用。時計は、テストが進められる固定の時刻）

`UsersTest`:
- `testCreatesUser`: 新しい sub → 行が 1 つ、返る User の `suspended` は false、`id` は 1 以上。
- `testSecondLoginUpdatesProfile`: 同じ sub で名前と画像を変えて呼ぶ → 行は 1 つのまま、名前が新しい、`created_at` は変わらず `last_login_at` が新しい時刻。
- `testEmailChangeKeepsSameUser`: 同じ sub、違う email → 同じ `id`。
- `testSameEmailDifferentSubIsAnotherUser`: 違う sub、同じ email → 別の `id`。
- `testEmojiNameRoundTrips`: 名前 `山田 🔌 太郎` がそのまま返る。
- `testDeleteRemovesSessions`: 利用者を消すと、その `sessions` の行も消える。

`SessionsTest`:
- `testCreateReturns64HexAndStoresOnlyHash`: 合言葉は `/^[0-9a-f]{64}$/`。テーブルに、合言葉そのものを含む列が無い（`token_hash` の 16 進が、合言葉と違う）。
- `testFindUserReturnsUser`、`testUnknownTokenIsNull`、`testMalformedTokenIsNull`（`''`、`'abc'`、64 文字の `z`、65 文字）。
- `testExpiredIsNull`: 時計を 30 日と 1 秒進める → null。30 日ちょうどの 1 秒前 → User。
- `testDeleteThenFindIsNull`、`testDeleteUnknownDoesNotThrow`。
- `testSuspendedUserIsNull`: `suspended_at` を入れる → null。
- `testCreateRemovesExpiredRows`: 期限切れの行を 1 つ作ってから `create` → 期限切れの行が無い。
- `testTwoSessionsForOneUserAreIndependent`: 片方を消しても、もう片方は使える。

`MigrationFilesTest` が、新しい 2 ファイルを通すこと（名前の形、1 ファイルに 1 文）。

- [ ] **Step 2: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "Users|Sessions|MigrationFiles"'`
Expected: FAIL（クラスが無い）

- [ ] **Step 3: 実装する**（SQL は、すべてプレースホルダ。時刻は、時計から `Y-m-d H:i:s` で渡す。`NOW()` を使わない）

- [ ] **Step 4: 通ることを確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(api): 利用者とセッションのテーブル"
```

---

### Task 3: Google の ID トークンの検証

**Files:**
- Modify: `api/composer.json`, `api/composer.lock`（`firebase/php-jwt` ^7.3 を `require` に）
- Create: `api/src/Net/HttpFetch.php`, `api/src/Auth/GoogleKeys.php`, `api/src/Auth/GoogleIdToken.php`, `api/src/Auth/InvalidIdToken.php`, `api/src/Auth/KeysUnavailable.php`
- Test: `api/tests/Auth/GoogleKeysTest.php`, `api/tests/Auth/GoogleIdTokenTest.php`, `api/tests/Auth/TestKeys.php`
- Modify: `CLAUDE.md`（「実行時のライブラリは `firebase/php-jwt` の 1 個」に直す）

**Interfaces:**
- Produces:
  - `App\Net\HttpFetch::create(): \Closure`。返す関数は `(string $url, int $timeoutSec): array{status:int, body:string, max_age:?int}`。`max_age` は、応答の `Cache-Control` の `max-age`。TLS の検証は有効。リダイレクトは追わない。つながらなければ `\RuntimeException`。本文は 1MB まで（超えたら例外）。
  - `App\Auth\GoogleKeys::__construct(\Closure $fetch, string $cacheFile, \Closure $clock)`、定数 `GoogleKeys::URL = 'https://www.googleapis.com/oauth2/v3/certs'`、`GoogleKeys::MIN_REFRESH_SECONDS = 60`
  - `GoogleKeys::get(): array`（JWKS の配列 `['keys' => [...]]`）、`GoogleKeys::refresh(): array`
  - `App\Auth\GoogleIdToken::__construct(GoogleKeys $keys, string $clientId, \Closure $clock)`
  - `GoogleIdToken::verify(string $jwt): array`（`array{sub:string, email:string, name:string, picture:?string}`）。通らなければ `InvalidIdToken`。鍵が手に入らなければ `KeysUnavailable`。
  - `Tests\Auth\TestKeys`: テスト用の RSA 2048 の鍵を `openssl_pkey_new` で作り、JWKS の配列と、`sign(array $claims, array $header = []): string` を返す補助。

**決まり（GoogleKeys）:**
- キャッシュのファイル（JSON: `fetched_at`、`expires_at`、`jwks`）が期限内なら、取りにいかない。期限は `fetched_at + max_age`。`max_age` が無い・0 なら 3600 秒。上限は 86400 秒。
- 期限切れなら取りにいく。状態コードが 200 でない、本文が JSON でない、`keys` が空 → 失敗として扱う。
- 失敗したとき：キャッシュに鍵があれば、それを返す（期限切れでも）。無ければ `KeysUnavailable`。
- `refresh()` は、前回の取得から 60 秒たっていなければ、取りにいかずにキャッシュを返す。
- ファイルは、一時ファイルに書いてから `rename` する。権限は 600。書けなくても、取得した鍵は返す（`error_log` に 1 行）。

**決まり（GoogleIdToken）:**
- 長さが 4096 文字を超える、または `.` で 3 つに分かれない → `InvalidIdToken`。
- ヘッダの `alg` が `RS256` でない → `InvalidIdToken`（ライブラリに渡す前に見る）。
- ヘッダの `kid` が手元の鍵に無ければ、`refresh()` を 1 回だけ呼ぶ。それでも無ければ `InvalidIdToken`。
- 署名と期限の検証は `Firebase\JWT\JWT::decode` と `Firebase\JWT\JWK::parseKeySet`（既定のアルゴリズムは `RS256`）。使い方は、入れた版の `vendor/firebase/php-jwt` のコードを読んで確かめる。時刻は、`JWT::$timestamp` に時計の値を入れる。時刻のずれの許容（`JWT::$leeway`）は 30 秒。ライブラリの例外は、すべて `InvalidIdToken` にする（元のメッセージは `error_log` に。トークンは書かない）。
- `iss` が `accounts.google.com` か `https://accounts.google.com`。`aud` が、文字列で、`$clientId` と一致。`sub` が空でない文字列。`email` が空でない文字列で、`email_verified` が `true`（真偽値か、文字列の `'true'`）。どれかが違えば `InvalidIdToken`。
- `name` が無ければ、`email` の `@` より前。`picture` は、`https://` で始まる文字列のときだけ採る。

- [ ] **Step 1: ライブラリを入れる**

Run: `docker compose --env-file .env.dev run --rm --user "$(id -u):$(id -g)" api sh -c 'cd /app && composer require firebase/php-jwt:^7.3'`
Expected: `composer.json` の `require` に 1 行、`composer.lock` が更新される。`find api ! -user "$(id -un)" | wc -l` が 0。

- [ ] **Step 2: 失敗するテストを書く**

`GoogleKeysTest`（取得の関数は、呼ばれた回数を数えるにせもの。キャッシュは一時フォルダ）:
- `testFetchesOnceThenUsesCache`: 2 回 `get()` → 取得は 1 回。
- `testRefetchesAfterMaxAge`: `max_age` 100、時計を 101 秒進める → 取得は 2 回。
- `testMissingMaxAgeDefaultsToOneHour`、`testMaxAgeIsCappedAtOneDay`。
- `testFetchFailureFallsBackToStaleCache`: 期限切れの後、取得が例外 → 古い鍵が返る。
- `testFetchFailureWithoutCacheThrows`: `KeysUnavailable`。
- `testNon200IsFailure`、`testInvalidJsonIsFailure`、`testEmptyKeysIsFailure`。
- `testRefreshWithin60SecondsDoesNotFetch`、`testRefreshAfter60SecondsFetches`。
- `testCacheFileIsMode600`、`testCorruptCacheFileIsIgnored`（中身が `not json` → 取りにいく）。

`GoogleIdTokenTest`（`TestKeys` の鍵。クライアント ID は `test-client.apps.googleusercontent.com`。にせの `GoogleKeys` は、`TestKeys` の JWKS を返す取得の関数で作る）:
- `testValidToken`: sub、email、name、picture が返る。
- `testIssuerWithScheme`: `iss` が `https://accounts.google.com` でも通る。
- 次のどれも `InvalidIdToken`: `testWrongAudience`、`testAudienceArray`（`aud` が配列）、`testWrongIssuer`、`testExpired`（`exp` が 31 秒前）、`testNotYetValid`（`iat` と `nbf` が 31 秒先）、`testAlgNone`（ヘッダ `alg: none`、署名なし）、`testHs256WithPublicKeyAsSecret`（公開鍵の PEM を共有鍵にして HS256 で署名）、`testTamperedPayload`（署名の後で本文の 1 文字を変える）、`testSignedByOtherKey`（別の鍵で署名、同じ kid）、`testEmailNotVerified`、`testMissingSub`、`testMissingEmail`、`testNotAJwt`（`'abc'`、`''`、`'a.b'`）、`testTooLong`（5000 文字）。
- `testExpiredWithinLeewayPasses`: `exp` が 20 秒前 → 通る。
- `testUnknownKidRefreshesOnce`: 最初の JWKS に無い kid。取り直すと入っている → 通る。取得は 2 回。
- `testUnknownKidAfterRefreshIsInvalid`: 取り直しても無い → `InvalidIdToken`。
- `testNameFallsBackToEmailLocalPart`、`testNonHttpsPictureIsDropped`（`javascript:alert(1)` と `http://…` → null）。
- `testEmailVerifiedAsStringTrue`: `'true'` でも通る。
- `testKeysUnavailablePropagates`: 鍵が取れない → `KeysUnavailable`。

- [ ] **Step 3: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "GoogleKeys|GoogleIdToken"'`
Expected: FAIL（クラスが無い）

- [ ] **Step 4: 実装する**

- [ ] **Step 5: 通ることを確かめる。本物の鍵の取得を 1 回だけ試す**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

Run: `docker compose --env-file .env.dev exec -T api php -r 'require "/app/vendor/autoload.php"; $r = (App\Net\HttpFetch::create())(App\Auth\GoogleKeys::URL, 10); echo $r["status"], " ", count(json_decode($r["body"], true)["keys"]), " ", var_export($r["max_age"], true), "\n";'`
Expected: `200`、鍵の数（2 以上）、`max_age` の数値。結果を報告に書く。

- [ ] **Step 6: `dist/` に入ることを確かめる**

Run: `scripts/build-dist.sh && ls dist/_private/vendor/firebase/php-jwt/src/JWT.php && find dist -type f | wc -l`
Expected: ファイルがある。ファイルの数を報告に書く（デプロイで送る件数の目安）。

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(api): Google の ID トークンを検証する"
```

---

### Task 4: ログインの API

**Files:**
- Create: `api/src/Auth/AuthController.php`
- Modify: `api/src/Kernel.php`, `api/public/index.php`, `api/config.dev.php`, `api/tests/TestDb.php`
- Test: `api/tests/Auth/AuthEndpointTest.php`

**Interfaces:**
- Consumes: Task 1 の `Request::cookie`、`Response::withCookie`、`Guard`。Task 2 の `Users`、`Sessions`。Task 3 の `GoogleIdToken`、`GoogleKeys`、`HttpFetch`、`InvalidIdToken`、`KeysUnavailable`。
- Produces:
  - 設定のキー: `google.client_id`（文字列。空なら、Google ログインは使えない）、`auth.allowed_emails`（文字列。カンマ区切り。空なら誰でも）。
  - `Kernel::__construct(Config $config, \Closure $pdoFactory, string $privateDir, ?\Closure $httpGet = null, ?array $serverTimezone = null, ?\Closure $httpFetch = null, ?\Closure $clock = null)`
  - `AuthController::currentUser(Request $request): ?array`（User か null）と `requireUser(Request $request): array`（無ければ 401 `UNAUTHENTICATED`）。後の区切りの API が使う。
  - Cookie の名前: `app_url` が `https://` で始まれば `__Host-cx_session`、そうでなければ `cx_session`。`Secure` も同じ条件。

**API（パスは `/api` の下）:**

| メソッドとパス | 本文 | 成功 | 失敗 |
|---|---|---|---|
| `GET /me` | — | 200 `{"user": User または null, "google_client_id": "…", "dev_login": 真偽値}` | — |
| `POST /auth/google` | `{"credential":"<ID トークン>"}` | 200 `{"user": User}` と Cookie | 400 `BAD_REQUEST`（credential が文字列でない）、401 `INVALID_CREDENTIAL`、403 `NOT_ALLOWED`（絞り込みの外）、403 `SUSPENDED`、503 `LOGIN_UNAVAILABLE`（鍵が取れない、またはクライアント ID が空） |
| `POST /auth/logout` | — | 200 `{"ok":true}` と、消す Cookie | —（ログインしていなくても 200） |
| `DELETE /me` | — | 200 `{"ok":true}` と、消す Cookie。利用者とセッションが消える | 401 `UNAUTHENTICATED` |
| `POST /auth/dev-login` | `{"email":"…","name":"…"}` | 200 `{"user": User}` と Cookie。`google_sub` は `dev:` + email | 経路が無い環境では 404 `NOT_FOUND` |

- 応答の User は `{"id":数値,"email":"…","name":"…","picture_url":"…" または null}`。`google_sub` と `suspended` は返さない。
- `dev_login` は、`env` が `development` か `test` のときだけ true。そのときだけ、`/auth/dev-login` の経路を登録する。
- `auth.allowed_emails` の比べ方は、前後の空白を除き、小文字にして、完全一致。絞り込みは `dev-login` にも掛ける。
- 停止された利用者は、`upsertFromGoogle` の結果の `suspended` が true のとき、セッションを作らずに 403 `SUSPENDED`。
- ログインに成功したら、古い Cookie のセッションがあれば消してから、新しいセッションを作る。
- `api/config.dev.php` に `'google' => ['client_id' => '']`、`'auth' => ['allowed_emails' => '']` を足す。`TestDb::config()` は、`env` を `test`、`google.client_id` を `test-client.apps.googleusercontent.com` にする。
- `index.php` は、`HttpFetch::create()` と、いまの時刻を返す時計を `Kernel` に渡す。キャッシュのファイルは `<private>/var/google-jwks.json`。

- [ ] **Step 1: 失敗するテストを書く**

`AuthEndpointTest`（`Kernel` を、`TestDb` の PDO、`TestKeys` の JWKS を返す取得の関数、進められる時計で作る。リクエストは `Host` と `X-Connections-Request: 1` を付ける補助で作る。応答の `Set-Cookie` から合言葉を取り出す補助を持つ）:

- `testMeWithoutCookie`: 200、`user` は null、`google_client_id` が設定の値、`dev_login` は true。
- `testGoogleLoginCreatesUserAndSession`: 正しいトークン → 200、`user.email` が一致、応答に `sub` という文字が無い、Cookie の属性に `HttpOnly` と `SameSite=Lax` と `Max-Age=2592000`。その Cookie で `GET /me` → `user` が返る。`users` が 1 行、`sessions` が 1 行。
- `testCookieNameAndSecureFollowAppUrl`: `app_url` が `https://…` の設定 → 名前が `__Host-cx_session` で `Secure` が付く。`http://localhost…` → `cx_session` で `Secure` が無い。
- `testInvalidCredentialIs401AndCreatesNothing`: 別の宛先のトークン → 401 `INVALID_CREDENTIAL`、`users` と `sessions` が 0 行、`Set-Cookie` が無い。
- `testCredentialMustBeString`: `{"credential":123}`、`{}`、本文が JSON でない → 400。
- `testKeysUnavailableIs503`、`testEmptyClientIdIs503`。
- `testAllowedEmailsBlocksOthers`: 絞り込みが `Owner@Example.com , second@example.com` → `owner@example.com` は通る、`third@example.com` は 403 `NOT_ALLOWED` で `users` が 0 行。
- `testSuspendedUserIs403`: 1 回ログインして `suspended_at` を入れる → 次のログインは 403 `SUSPENDED`、新しい `sessions` が無い。前の Cookie の `GET /me` は `user: null`。
- `testLogoutDeletesSession`: ログアウト → 200、Cookie の `Max-Age=0`、`sessions` が 0 行、前の Cookie の `GET /me` は `user: null`。
- `testLogoutWithoutCookieIs200`。
- `testSecondLoginReplacesOldSession`: Cookie を持ったままもう 1 回ログイン → `sessions` は 1 行、古い合言葉は使えない。
- `testExpiredCookieIsAnonymous`: 時計を 31 日進める → `GET /me` は 200 で `user: null`。
- `testGarbageCookieIsAnonymous`: Cookie が `x`、`<script>`、64 文字の 16 進（存在しない） → 200 で `user: null`。
- `testDeleteMeRemovesUser`: 200、`users` と `sessions` が 0 行、Cookie が消える。同じ Google の利用者でもう 1 回ログインすると、新しい `id` になる。
- `testDeleteMeWithoutLoginIs401`。
- `testWritesNeedCsrfHeader`: `X-Connections-Request` なしの `POST /auth/google`、`POST /auth/logout`、`DELETE /me` → 403 `CSRF`。
- `testDevLoginWorksInTestEnv`: 200、`user.email` が一致。
- `testDevLoginIs404OutsideDevAndTest`: `env` が `staging` と `production` の設定 → 404 `NOT_FOUND`、`GET /me` の `dev_login` は false。
- `testRequireUserThrows401`: `AuthController::requireUser` が、Cookie なしで 401 `UNAUTHENTICATED`。
- `testNothingSensitiveIsLogged`: `error_log` の出力先を一時ファイルにして、失敗するログインと成功するログインを 1 回ずつ行う → ファイルに、トークン、合言葉、メールアドレスが含まれない。

- [ ] **Step 2: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter AuthEndpoint'`
Expected: FAIL（経路が無く 404）

- [ ] **Step 3: 実装する**

- [ ] **Step 4: 通ることを確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

- [ ] **Step 5: 手元の API を curl で確かめる**

Run（`.env.dev` の `API_PORT` を使う）:
```bash
curl -s -i -X POST -H 'X-Connections-Request: 1' -H 'Content-Type: application/json' -d '{"email":"user@example.com","name":"テスト"}' http://localhost:$API_PORT/api/auth/dev-login | grep -i -E '^HTTP|^set-cookie|"user"'
```
Expected: `200`、`Set-Cookie: cx_session=…; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax`、`"user":{…}`

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(api): Google ログイン、ログアウト、退会、開発用の代替のログイン"
```

---

### Task 5: デプロイの設定と、外からの確認

**Files:**
- Modify: `tools/deploy/src/configPhp.ts`, `tools/deploy/src/cli.ts`, `tools/deploy/test/configPhp.test.ts`
- Modify: `scripts/deploy.sh`, `scripts/rehearse-deploy.sh`, `scripts/smoke.sh`, `scripts/test.sh`, `.env.deploy.example`
- Modify: `docs/setup-lolipop.md`

**Interfaces:**
- Consumes: Task 4 の設定のキーと API。
- Produces:
  - `.env.<環境>` のキー: `GOOGLE_CLIENT_ID`（必須）、`ALLOWED_EMAILS`（省略できる。カンマ区切り）。
  - `ConfigValues` に `googleClientId: string`、`allowedEmails: string`。`renderConfigPhp` は `'google' => ['client_id' => …]`、`'auth' => ['allowed_emails' => …]` を書く。
  - `scripts/smoke.sh` の環境変数 `SMOKE_DEV_LOGIN`（`absent` か `present`。省略時は `absent`）。

**決まり:**
- `GOOGLE_CLIENT_ID` は `^[0-9a-z-]+\.apps\.googleusercontent\.com$`。`ALLOWED_EMAILS` は、空か、`^[A-Za-z0-9._%+@, -]+$`。どちらも、`deploy.sh` がサーバにつなぐ前に確かめ、合わなければキーの名前だけを出して止まる。
- `ALLOWED_EMAILS` と `GOOGLE_CLIENT_ID` を、`cli.ts` の伏せ字の対象に足す。`ALLOWED_EMAILS` は、カンマで分けたそれぞれも対象にする。
- `production` で `ALLOWED_EMAILS` が空のときは、`deploy.sh` が確認の問いの前に 1 行出す：「ALLOWED_EMAILS が空です。だれでもログインできます」。止めはしない。
- `rehearse-deploy.sh` の `.env.trial` に `GOOGLE_CLIENT_ID=000000000000-trial.apps.googleusercontent.com` と `ALLOWED_EMAILS=user@example.com` を足す。
- `.env.deploy.example` に 2 つのキーを足す（値は `GOOGLE_CLIENT_ID=` を空に、`ALLOWED_EMAILS=user@example.com`。コメントで、取り方と意味を書く）。
- `deploy.sh` は `SMOKE_DEV_LOGIN=absent` で smoke を呼ぶ。`test.sh` の手元の dist の smoke は `SMOKE_DEV_LOGIN=present`。

**smoke に足す確認:**

| 名前 | リクエスト | 期待 |
|---|---|---|
| `GET /api/me はログインなしで user が null` | GET `/api/me` | 200、本文に `"user":null` |
| `POST /api/auth/logout は独自のヘッダなしで 403` | POST、ヘッダなし | 403、`"code":"CSRF"` |
| `POST /api/auth/google は、にせのトークンを 401 で断る` | POST、`X-Connections-Request: 1`、本文は ID トークンの形をした 900 文字ほどの文字列（`eyJ…` で始まる 3 つの部分。中身はでたらめ） | 401、`"code":"INVALID_CREDENTIAL"`（403 なら WAF が止めている。NG として報告する） |
| `代替のログインが無い`（`absent` のとき） | POST `/api/auth/dev-login`、ヘッダあり、本文 `{"email":"user@example.com","name":"x"}` | 404、`"code":"NOT_FOUND"` |
| `代替のログインがある`（`present` のとき） | 同じ | 200。続けて、返った Cookie で `GET /api/me` が `"email":"user@example.com"` を含み、`DELETE /api/me` が 200 |

smoke の `req` は、Cookie を受け取って次のリクエストに付けられるようにする（curl の `-c` と `-b`。一時ファイル。終わったら消す）。

- [ ] **Step 1: 失敗するテストを書く**（`configPhp.test.ts`）

- 生成した PHP を本物の PHP に読ませて、`google.client_id` と `auth.allowed_emails` が元の値と一致する。
- `allowedEmails` が `a'b@example.com, "c"@example.com` でも、そのまま戻る（引用符の逃がし）。
- `googleClientId` が形に合わない（`'; phpinfo(); //`）→ 例外。メッセージに値が入らない。

Run: `pnpm --dir tools/deploy exec vitest run test/configPhp.test.ts`
Expected: FAIL

- [ ] **Step 2: 実装する**（`configPhp.ts`、`cli.ts`、`deploy.sh`、`rehearse-deploy.sh`、`smoke.sh`、`test.sh`、`.env.deploy.example`）

- [ ] **Step 3: 止まるべきところで止まることを確かめる**

一時フォルダに写したスクリプトの断片か、`.env.trial` を使って、次を確かめる（`.env.staging` と `.env.production` は開かない・作らない）: `GOOGLE_CLIENT_ID` が無い → 止まる。形が違う → 止まる。`ALLOWED_EMAILS` に `$(id)` → 止まる。どれも、サーバにつなぐ前。出力に値が出ない。

- [ ] **Step 4: 全体を通す**

Run: `scripts/test.sh`
Expected: exit 0。smoke の新しい行がすべて OK。

Run（コミットの後）: `scripts/rehearse-deploy.sh`
Expected: exit 0。出力に `127.0.0.1`、ポート番号、`trial.example.com`、`localhost`、合言葉、`user@example.com` が無い。`代替のログインが無い` が OK。

- [ ] **Step 5: 手引きを直す**（`docs/setup-lolipop.md`）

「Google のログインの準備」の節を足す: Google Cloud のコンソールでプロジェクトを作る → 同意画面（外部。アプリ名、連絡先）→ 認証情報で「OAuth クライアント ID」（種類はウェブ アプリケーション）を作る → 「承認済みの JavaScript 生成元」に、そのサイトの URL（`https://connections.example.com` の形。末尾のスラッシュなし）を入れる → クライアント ID を `.env.<環境>` の `GOOGLE_CLIENT_ID` に書く。クライアントの秘密（シークレット）は使わないので、どこにも書かない。確認用と本番で、クライアントを分けても、1 つに両方の生成元を入れてもよい。`ALLOWED_EMAILS` の意味。画面のメニューの名前は変わることがある、と書く。

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(deploy): Google のクライアント ID と、ログインできるアドレスの設定。smoke にログインの確認"
```

---

### Task 6: 画面

**Files:**
- Create: `web/src/api/client.ts`, `web/src/api/session.ts`, `web/src/auth/google.ts`, `web/src/auth/SignIn.tsx`, `web/src/auth/DevSignIn.tsx`, `web/src/auth/Account.tsx`
- Modify: `web/src/App.tsx`, `web/src/index.css`
- Test: `web/src/api/client.test.ts`, `web/src/api/session.test.ts`, `web/src/auth/google.test.ts`

**Interfaces:**
- Consumes: Task 4 の API。
- Produces:
  - `type ApiError = { status: number; code: string; message: string }`、`class ApiFailure extends Error { readonly error: ApiError }`
  - `apiFetch<T>(path: string, init?: { method?: string; body?: unknown }, fetchImpl?: typeof fetch): Promise<T>`。`/api` + path を呼ぶ。GET でなければ `X-Connections-Request: 1` を付ける。`body` があれば JSON にして `Content-Type` を付ける。`credentials: 'same-origin'`。2xx でなければ `ApiFailure`（本文が誤りの形でなければ `code: 'UNKNOWN'`）。つながらなければ `ApiFailure`（`status: 0`、`code: 'NETWORK'`）。
  - `type User = { id: number; email: string; name: string; picture_url: string | null }`
  - `type Me = { user: User | null; google_client_id: string; dev_login: boolean }`
  - `fetchMe()`、`signInWithGoogle(credential: string): Promise<User>`、`signInDev(email: string, name: string): Promise<User>`、`signOut(): Promise<void>`、`deleteAccount(): Promise<void>`（どれも最後の引数に `fetchImpl`）
  - `loadGoogleScript(doc?: Document): Promise<void>`（`https://accounts.google.com/gsi/client` を 1 回だけ読み込む。失敗したら reject。次に呼ぶと、もう 1 回試す）
  - `messageFor(code: string): string`（誤りのコードから、画面に出す日本語の文）

**画面の決まり:**
- 起動したら `fetchMe`。待つ間は「確認中…」。失敗したら「サーバにつながりません」と、やり直すボタン。
- ログインしていないとき（`SignIn`）: アプリの名前、1 行の説明、Google のボタン（`google.accounts.id.initialize({ client_id, callback })` と `renderButton`）、「ログインすると、Google から名前、メールアドレス、プロフィールの画像を受け取ります」という文。`google_client_id` が空なら、ボタンの代わりに「このサーバでは、Google ログインが設定されていません」。スクリプトを読めなければ「Google のログインを読み込めません」。
- ログインの失敗は、コードごとに文を出す: `NOT_ALLOWED`「このアカウントでは、まだ利用できません」、`SUSPENDED`「このアカウントは停止されています」、`LOGIN_UNAVAILABLE`「いま、ログインできません。しばらくしてから試してください」、`INVALID_CREDENTIAL`「ログインを確認できませんでした。もう一度試してください」、`NETWORK`「サーバにつながりません」、そのほか「エラーが起きました」。
- `DevSignIn` は、`import.meta.env.DEV` かつ `me.dev_login` のときだけ表示する。`App.tsx` では `import.meta.env.DEV ? <DevSignIn …/> : null` の形で書き、本番のビルドから部品ごと落ちるようにする。
- ログインしているとき（`Account`）: 名前、メールアドレス、画像（`referrerPolicy="no-referrer"`、`alt=""`）、ログアウトのボタン、退会のボタン。退会は、「退会すると、登録した内容がすべて消えます。元に戻せません」と出して、もう 1 回押させる。
- 画面の下に、小さく `release` を出す（`fetchHealth` は残す）。
- 状態の管理のライブラリ、ルーターは、まだ入れない（区切り 4 で決める）。

- [ ] **Step 1: 失敗するテストを書く**

`client.test.ts`（`fetchImpl` は、呼ばれた引数を記録するにせもの）:
- GET は `X-Connections-Request` を付けない。POST と DELETE は付ける。`credentials` は `same-origin`。URL は `/api` + path。
- `body` があれば `Content-Type: application/json` と、JSON の本文。
- 401 で本文が `{"error":{"code":"INVALID_CREDENTIAL","message":"…"}}` → `ApiFailure`、`error.status` 401、`error.code` が一致。
- 500 で本文が HTML → `code: 'UNKNOWN'`。`fetchImpl` が reject → `status: 0`、`code: 'NETWORK'`。

`session.test.ts`:
- `fetchMe` は、形の正しい本文をそのまま返す。`user` の `picture_url` が null でも通る。形が違う（`user` が文字列、`google_client_id` が無い）→ `ApiFailure`（`code: 'UNKNOWN'`）。
- `signInWithGoogle('tok')` は `POST /api/auth/google` に `{"credential":"tok"}` を送り、`user` を返す。
- `signOut` は `POST /api/auth/logout`、`deleteAccount` は `DELETE /api/me`。
- `messageFor` が、上の 5 つのコードと、知らないコードに、決まった文を返す。

`google.test.ts`（`document` のにせもの）:
- 2 回呼んでも、`script` の要素は 1 つ。`src` は `https://accounts.google.com/gsi/client`。
- `onerror` → reject。その後にもう 1 回呼ぶと、新しい要素で試す。

Run: `pnpm --dir web exec vitest run`
Expected: FAIL（ファイルが無い）

- [ ] **Step 2: 実装する**

- [ ] **Step 3: 通ることを確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web build`
Expected: すべて通る

- [ ] **Step 4: 本番のビルドに、代替のログインが入っていないことを確かめる**

Run: `grep -rl 'dev-login' web/dist/assets | wc -l`
Expected: `0`

- [ ] **Step 5: 開発用のサーバで、目で確かめる**

`scripts/dev.sh` で起動し、Vite の開発サーバを Playwright（Task 7 のイメージ。まだ無ければ `mcr.microsoft.com/playwright` のイメージを 1 回だけ使う）か、`cc1-display run` の中のブラウザで開いて、未ログインの画面、代替のログインの後の画面、退会の確認の画面を、それぞれ画像に撮って読む。報告に、見えたものを書く。

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(web): ログイン、ログアウト、退会の画面"
```

---

### Task 7: 通しの確認（Playwright）

**Files:**
- Create: `e2e/package.json`, `e2e/pnpm-lock.yaml`, `e2e/playwright.config.ts`, `e2e/tsconfig.json`, `e2e/tests/login.spec.ts`
- Modify: `compose.yaml`（profile `e2e` のサービス `e2e`）、`scripts/test.sh`、`.github/workflows/ci.yml`、`.gitignore`（`e2e/node_modules/`、`e2e/test-results/`、`e2e/playwright-report/`）、`README.md`

**Interfaces:**
- Consumes: 手元の `dist` サービス（`env` は `development`。代替のログインの API がある）。Task 6 の画面。
- Produces: `scripts/test.sh` の最後に「== e2e ==」の段。

**決まり:**
- `@playwright/test` の版を 1 つに決め、`compose.yaml` の `e2e` サービスのイメージは、同じ版の `mcr.microsoft.com/playwright:v<版>-noble`（ダイジェストで固定し、タグをコメントに書く）。ホストにブラウザを入れない。
- `e2e` サービスは、ポートを公開しない。`network_mode: "service:dist"` で `dist` サービスと同じネットワークの名前空間に入り、`http://localhost` で開く（`dist` の設定の `app_url` は `http://localhost:23408`。Task 1 のホスト名の検査は、ポートを除いて比べるので通る）。この形が使えなければ、ホスト名の検査を緩めたり、`dist` の設定を書き換えたりせず、報告して相談する。
- リポジトリの `e2e/` を重ね、`--user "$(id -u):$(id -g)"` で動かす。依存は、ホストで `pnpm --dir e2e install --frozen-lockfile` で入れたものを使う（`web/` と同じやり方。README の「初回の準備」に足す）。`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` で、ホストにブラウザを落とさない。
- ブラウザは Chromium だけ。画面の幅は、PC（1280×800）と、スマホ（390×844）の 2 つ。
- 失敗したときの画像と記録は `e2e/test-results/` に残す（Git の管理外）。

**テスト（`login.spec.ts`）:**
- `未ログインの画面`: `/` を開く → 見出しにアプリの名前。「Google ログインが設定されていません」の文（手元の設定はクライアント ID が空）。ページのどこにも、代替のログインの入力欄が無い（本番のビルド）。
- `ログインして、ログアウトする`: `page.request.post('/api/auth/dev-login', { headers: { 'X-Connections-Request': '1' }, data: { email: 'user@example.com', name: '通し 太郎' } })` → `/` を開く → 名前とメールアドレスが見える → ログアウトのボタン → 未ログインの画面に戻る → 再読み込みしても未ログイン。
- `退会する`: ログイン → 退会のボタン → 確認の文が見える → もう 1 回押す → 未ログインの画面。同じアドレスでもう 1 回ログインすると、入れる（新しい利用者として）。
- `別サイトからの書き込みは通らない`: `page.request.post('/api/auth/logout')`（ヘッダなし）→ 403。
- `Cookie は、スクリプトから読めない`: ログインの後、`page.evaluate(() => document.cookie)` に `cx_session` が含まれない。
- `深いパスでも画面が出る`: `/some/deep/path` を開く → アプリの名前が見える。

- [ ] **Step 1: テストを書き、失敗を確かめる**

画面の見出しの文言などを、わざと違う値にした版で 1 回実行して、失敗することを確かめる（テストが空振りしないこと）。その出力を報告に残す。

Run: `docker compose --env-file .env.dev --profile dist --profile e2e run --rm --user "$(id -u):$(id -g)" e2e`
Expected: 1 回目は FAIL（わざと違えた値）。直して PASS（PC とスマホで、6 件ずつ）。

- [ ] **Step 2: `scripts/test.sh` と CI に足す**

`test.sh` の dist の段の後に、e2e の段を足す。失敗したら `status=1`。後片付けは、`e2e` のコンテナだけ。`ci.yml` の `dist` ジョブ（`scripts/test.sh` を丸ごと呼んでいる）で動くことを、ファイルを読んで確かめる。イメージの取得に時間がかかるので、ジョブの制限時間を見直す。

Run: `scripts/test.sh`
Expected: exit 0

Run: `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`
Expected: 指摘なし

- [ ] **Step 3: 後に残るものを確かめる**

Run: `git status --short && find . -path ./node_modules -prune -o -path '*/node_modules' -prune -o ! -user "$(id -un)" -print | head`
Expected: どちらも空

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "test(e2e): ログイン、ログアウト、退会の通しの確認"
```

---

### Task 8: 確認用の環境と本番へ出し、実測する

この Task は、利用者と一緒に進める。利用者の操作と承認が要る箇所を **【利用者】** と書く。エージェントは、`.env.*` と `.private-names` の中身を表示しない。

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（9.3 節に、実測の結果を足す）
- Modify: `docs/setup-lolipop.md`（実際に必要だった手順に直す）
- Create: `docs/journal/03-login.md`
- Create（Git の管理外）: `articles/03-login.md`

- [ ] **Step 1: 【利用者】Google のログインの準備**

`docs/setup-lolipop.md` の「Google のログインの準備」を行い、`.env.staging` と `.env.production` に `GOOGLE_CLIENT_ID` と `ALLOWED_EMAILS`（自分のアドレス）を足す。クライアント ID と、Google Cloud のプロジェクトの名前を、`.private-names` に足す。

- [ ] **Step 2: 【利用者の承認】ブランチを push し、CI が通ることを確かめる**

push の前に、`.private-names` と、`.env.*` の URL のホスト名が、ファイルにも履歴にも無いことを確かめる。

- [ ] **Step 3: 【利用者の承認】確認用の環境へデプロイする**

Run: `scripts/deploy.sh staging --yes`
Expected: migrate が `0002` と `0003` を適用。smoke がすべて OK。

失敗したときの見方：
- すべてが 421 → サーバの手前の中継が、`Host` を書き換えている。`scripts/probe.sh` も 421 になる。【利用者】に伝え、どのヘッダに元のホスト名が入っているかを調べる方法を相談する（推測でヘッダを信じない）。
- にせのトークンの確認が 403 → WAF が、ID トークンの形の本文を止めている。【利用者】に、管理画面の WAF のログで規則の名前を見てもらい、対処を相談する。
- 鍵の取得に失敗（503）→ `_private/var/` に書けるか、外への HTTPS が通るかを `scripts/probe.sh` で見る。

- [ ] **Step 4: 【利用者】ブラウザで、本物の Google ログインを試す**

確かめてもらうこと: ボタンが出る。ログインできる。名前と画像が出る。再読み込みしてもログインしたまま。ログアウトできる。絞り込みに無い別のアカウントでは「まだ利用できません」と出る。スマホのブラウザでも同じ。退会して、もう 1 回ログインできる。

ボタンが出ない・押しても進まないときは、ブラウザの開発者ツールのコンソールの文を教えてもらう（「承認済みの JavaScript 生成元」の設定の違いが多い）。

- [ ] **Step 5: 【利用者】PHP を CGI 版に切り替えて、ログインをもう 1 回試す**

> 省いた（利用者の判断。2026-12-23）。本番はモジュール版で動かしている。CGI 版でのログインは、お試しのライトを契約するときに確かめる。設計書の 9.3 節の「まだ確かめていないこと」に書いた。

反映に 10 分以上かかる。`scripts/probe.sh staging` の `sapi` で切り替わったことを見てから試す。smoke と、ブラウザでのログイン。終わったら、モジュール版に戻してもらう。

- [ ] **Step 6: 実測の結果を、設計書の 9.3 節と手引きに書く**

書くこと: サーバの手前の中継と `Host` ヘッダ。WAF と ID トークン。Google の鍵の `max-age`。`__Host-` の付いた Cookie が、手前のキャッシュを通っても届くか。ログインした後の `/api/me` の応答が、キャッシュされていないこと（`x-cache`）。CGI 版での動作。デプロイで送ったファイルの数と、かかった時間。

- [ ] **Step 7: 記録と、記事の下書きを書く**

`docs/journal/03-login.md`: 決めたことと理由（セッションをテーブルに持つ、絞り込み、ホスト名の検査）、詰まった点と解決、実測した事実、ライトにない機能を使っていないことの確認。実名を書かない。
`articles/03-login.md`: 会員登録を作らないログインのしくみ。ID トークンを自分のサーバで確かめる理由と、確かめる項目。なぜ PHP の組み込みのセッションを使わなかったか。別サイトからの書き込みの防ぎ方。Google Cloud の設定の手順と、つまずく点。

- [ ] **Step 8: 【利用者の承認】main にマージし、【利用者】が本番へデプロイする**

Run（利用者が端末で）: `scripts/deploy.sh production`
Expected: 最後の文まで進む。その後、【利用者】が本番でログインを 1 回試す。

- [ ] **Step 9: Commit**

```bash
git add docs && git commit -m "docs: 区切り 3 の記録と、ログインの実測"
```

---

## この計画の後

- 区切り 4：機器の定義と取り込み。画面のルーターと、データの取得のしかたを、そこで決める。`AuthController::requireUser` を使う。
- 区切り 8 に回したもの：利用規約とプライバシーポリシー（用意できたら、本番の `ALLOWED_EMAILS` を空にする）、回数制限、管理者と停止の操作、期限切れのセッションの定期的な掃除（いまは、ログインのたびに消している）。

### 全体レビューから持ち越したこと

- 区切り 4：書き込みの判定を、安全なメソッドの許可リストにする。門番が 413 の判定より先であることのテスト。Google のスクリプトの読み込みに失敗したときの、やり直しのボタン。`initialize` の重複の呼び出し。画面の部品のテスト。
- アップロードを入れる区切り：multipart では 413 の判定を飛ばしているので、受け取る側で大きさの超過を検出する。
- 区切り 8：古い鍵の使い回しの年齢の上限。停止された利用者のログインで upsert が走ること。ログの大きさの上限と回数制限。ページを枠に入れさせないヘッダ（Google のボタンが動くことを確かめる）。
- CI を次に触るとき：action をコミットの番号で固定する。
- `deploy.sh` を次に触るとき：文字の検査をロケールに左右されない形にする。
- 無料の 10 日の契約で確かめるとき：curl が無い環境用の通信の実装（全体の制限時間がなく、まだ動かしていない）。
