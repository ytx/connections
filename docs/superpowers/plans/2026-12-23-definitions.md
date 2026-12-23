# 機器の定義と取り込み（区切り 4）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 機器、ケーブル、アダプタの定義（製品の情報とポートの構成）を登録して直せるようにし、ほかの人の定義を探して写しとして取り込み、元の更新を項目ごとに選んで取り込めるようにする。

**Architecture:** 定義は `definitions` と `definition_ports` の 2 つのテーブルに持つ。写しは、取り込み元の定義と版番号を覚え、ポートは写しても変わらないポートキーで対応を取る。差分の計算と取り込みの適用は、サーバの 1 つのクラスで行う（画面は、差分を表示して選ぶだけ）。画面は、ルーターとデータ取得のライブラリを入れ、ページに分ける。

**Tech Stack:** PHP 8.3〜8.5（素の PHP。実行時のライブラリは増やさない）、MySQL 8.4、React 19 + TypeScript + Vite、React Router、TanStack Query、zod、Vitest + Testing Library（jsdom）、PHPUnit 12、Playwright（Docker の中）。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`（5.1 言葉、5.2 定義と取り込み、5.3 ポート、5.4 ケーブルとアダプタ、6.6 データ、8 章 任せること、9.3 実測）

## 設計書からの変更と、私の判断

実装の前に、Task 1 の最初の手順で、設計書をこのとおりに直す（5.2、6.3、6.6。「私の判断」と書き添える）。

- **差分の計算と取り込みの適用は、サーバで行う。** 取り込みは、相手のポートキーを自分の定義に写す操作なので、サーバが相手の定義を読んで確かめる必要がある。計算を 1 か所にする。
- **版番号は、内容が変わったときだけ 1 増える。** 何も変えずに保存しても増えない（写しを持つ人に、中身のない「更新があります」を出さないため）。
- **保存には、読んだときの版番号を付ける。** 違っていたら 409 で断る（2 つの画面で開いて、片方の変更を消してしまうのを防ぐ）。取り込みでは、相手の版番号も付ける。差分を見た後に相手が直していたら、409 で断り、差分を見直してもらう。
- **自分の定義の写しは作れない**（409）。写しは、ほかの人の定義を使うためのもの。
- **覚えている版番号を進めるのは、取り込み元として覚えている定義から取り込んだときだけ。** ほかの定義から取り込んでも、取り込み元の記録は変えない。
- **取り込まれた回数は、定義の列（`import_count`）で数える。** 新しい写しが作られるたびに 1 増える。写しが消えても減らない。
- **大きさと長さは、cm で、小数 1 桁まで。**
- **上限**：1 人の定義は 500 個まで。1 つの定義のポートは 100 個まで。回数制限（区切り 8）ができるまでの歯止め。
- **この区切りでは入れないもの**
  - 「自分の結線で使っているポートは消さない」「実物がある定義は消せない」。実物と結線のテーブルが、まだ無い。区切り 5 で入れる。差分の応答には、そのための `in_use`（いまは、いつも false）を先に入れておく。
  - 報告と、管理者が定義を隠す操作（区切り 8）。`definitions.hidden_at` の列と、「隠された定義は、持ち主にしか見えない」という判定だけを入れる。
- **画面のライブラリ**：ルーターは React Router、サーバのデータの取得は TanStack Query、応答の形の検査は zod。4each の標準に寄せた。見た目は、これまでどおり素の CSS（Tailwind は入れない。送るファイルと説明する量を増やさないため）。フォームのライブラリは入れない。
- **更新の API は PUT を使う。** 確認用の環境で、PUT、PATCH、DELETE がアプリまで届くことを確かめた（2026-12-23。モジュール版）。

## Global Constraints

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron を使わない（この計画では 0 個）。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。PHP の設定を `.htaccess` や php.ini に書かない。
- 1 回のリクエストは、30 秒と 128M に収まる（CGI 版の初期値）。
- Composer で入れる実行時のライブラリは `firebase/php-jwt` の 1 個だけ。増やさない。開発用は PHPUnit だけ。
- API の認証に `Authorization` ヘッダを使わない。ログインは Cookie（`AuthController::requireUser`）。
- テーブルの変更は、`api/migrations/` の番号付きの SQL。1 ファイルに 1 文。名前は `^\d{4}_[a-z0-9_]+\.sql$`。
- SQL は、すべてプレースホルダ。時刻は、注入した時計（UTC）から `Y-m-d H:i:s` で渡す。`NOW()` を使わない。
- 応答の誤りの形は `{"error":{"code":"…","message":"…"}}`。入力の誤りは 422 `VALIDATION` で、`error.fields`（欄の名前 → 日本語の文）を足す。
- **ほかの人の定義についての応答に、持ち主を示すもの（利用者の id、名前、メールアドレス、画像）を入れない。**
- 定義の内容（名前、メモ、URL）、メールアドレス、名前を、ログに書かない。
- WAF を無効にしない。除外の規則を足さない。
- 秘密の値、実際のドメイン名、ホスト名、アカウント名、メールアドレス、Google のクライアント ID を、リポジトリのファイルに書かない。例には `connections.example.com` と `user@example.com` を使う。
- エージェントは、`.env.staging`、`.env.production`、`.private-names` の中身を表示しない、会話に書かない。
- 本番へのデプロイは、利用者が端末で実行する。
- Docker の中で作るファイルの持ち主を root にしない（`--user "$(id -u):$(id -g)"`）。
- 画面のライブラリは、入れる時点の最新の安定版を入れ、入れた版の公式の文書を読んでから使う（古い版の書き方を、記憶で書かない）。
- 文書、コメント、コミットの文は日本語。コミットは `feat/definitions` ブランチに行う。main へのマージと push は、利用者の指示を受けてから。
- `articles/` は Git の管理外。

## Review Focus

1. **ほかの人の定義への書き込みと、隠された定義**：ほかの人の定義への PUT、DELETE、取り込み先としての指定は 403 `FORBIDDEN`。隠された定義は、持ち主以外には 404 で、検索に出ず、写しも差分も作れない。→ Task 3、Task 4
2. **持ち主が漏れる**：検索、定義の表示、差分、写しの一覧のどの応答にも、ほかの人の id、名前、メールアドレスが無い。→ Task 3、Task 4、Task 8
3. **古い内容での保存**：版番号の違う保存は 409 `VERSION_CONFLICT`。差分を見た後に相手が変わっていたら 409 `OTHER_CHANGED`。どちらも、何も書き換えない。→ Task 3、Task 4
4. **変な入力**：101 個のポート、長すぎる名前、`javascript:` の URL、制御文字、数値のはずの欄に文字列、ポートが配列でない、検索の語に `%` と `_`（文字として探す）、絵文字。どれも 422 か、正しく扱う。500 にならない。→ Task 2、Task 3
5. **消えるときの連鎖と、対応の取れない取り込み**：退会すると、自分の定義とポートは消え、ほかの人が取り込んだ写しは残る（取り込み元の記録だけを失う）。元の定義を消したときも同じ。ポートキーが 1 個も一致しない定義からの取り込みは、誤りにせず、その旨を伝える。→ Task 3、Task 4、Task 7

---

### Task 1: 持ち越しの直しと、入力の誤りの形

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（上の「設計書からの変更」のとおり）、`CLAUDE.md`（計画の一覧にこの計画を足す。ブランチの例を `feat/definitions` に）
- Modify: `api/src/Http/Guard.php`, `api/src/Http/HttpError.php`, `api/src/Kernel.php`
- Test: `api/tests/Http/GuardTest.php`, `api/tests/KernelTest.php`
- Modify: `scripts/smoke.sh`

**Interfaces:**
- Consumes: `App\Http\Guard::check(Request, string $appUrl): void`、`App\Http\HttpError(int $status, string $errorCode, string $message)`
- Produces:
  - `HttpError::__construct(int $status, string $errorCode, string $message, array $fields = [])`、`public readonly array $fields`（`array<string,string>`。欄の名前 → 文）
  - `Kernel` は、`$fields` が空でないとき、応答を `{"error":{"code":…,"message":…,"fields":{…}}}` にする。空なら、これまでと同じ形。
  - `Guard` は、メソッドが `GET`、`HEAD`、`OPTIONS` **以外**のとき（`/_ops/` を除く）、独自のヘッダと Origin を確かめる。

- [ ] **Step 1: 設計書と `CLAUDE.md` を直す**

- [ ] **Step 2: 失敗するテストを書く**

`GuardTest` に足す:

| テスト | リクエスト | 期待 |
|---|---|---|
| `testUnknownMethodNeedsHeader` | メソッド `PROPFIND`、`QUERY`、`FOO`、ヘッダなし | 403 `CSRF` |
| `testUnknownMethodWithHeaderPasses` | `QUERY`、`X-Connections-Request: 1` | 例外なし |
| `testHeadAndOptionsPassWithoutHeader` | `HEAD`、`OPTIONS`、ヘッダなし | 例外なし |

`KernelTest` に足す:
- `testWrongHostWinsOverPayloadTooLarge`: Host が違い、`Content-Length: 100`、本文が空の POST → 421（413 ではない）。
- `testCsrfWinsOverPayloadTooLarge`: Host は正しく、独自のヘッダが無く、`Content-Length: 100`、本文が空の POST → 403 `CSRF`。
- `testValidationErrorCarriesFields`: 経路の処理が `new HttpError(422, 'VALIDATION', '入力を確かめてください', ['name' => '名前を入れてください'])` を投げる → 422、本文の `error.fields.name` が一致。`fields` が空の `HttpError` では、本文に `fields` のキーが無い。（経路を足す手段が `Kernel` に無ければ、`Kernel` の誤りの応答を作る部分を、テストできる形に取り出す）

- [ ] **Step 3: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "Guard|Kernel"'`
Expected: FAIL（`PROPFIND` が通ってしまう、`fields` が無い）

- [ ] **Step 4: 実装する**

- [ ] **Step 5: smoke に 1 行足す**

`PUT /api/nope`（独自のヘッダあり、本文 `{"name":"x"}`）が 404 で、本文に `"code":"NOT_FOUND"`（PUT が、サーバの手前で止められずにアプリまで届くこと）。

- [ ] **Step 6: 通ることを確かめる**

Run: `scripts/test.sh`
Expected: exit 0

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat(api): 書き込みの判定を許可リストに。入力の誤りを欄ごとに返す"
```

---

### Task 2: テーブルと、入力の検査

**Files:**
- Create: `api/migrations/0004_create_definitions.sql`, `api/migrations/0005_create_definition_ports.sql`
- Create: `api/src/Definitions/PortShapes.php`, `api/src/Definitions/DefinitionInput.php`
- Test: `api/tests/Definitions/DefinitionInputTest.php`, `api/tests/Definitions/DefinitionTablesTest.php`

**テーブル:**

```sql
CREATE TABLE definitions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(16) NOT NULL,
  maker VARCHAR(100) NOT NULL,
  model VARCHAR(100) NOT NULL,
  name VARCHAR(200) NOT NULL,
  purchase_url VARCHAR(2048) NULL,
  manual_url VARCHAR(2048) NULL,
  memo TEXT NOT NULL,
  width_cm DECIMAL(5,1) NULL,
  depth_cm DECIMAL(5,1) NULL,
  height_cm DECIMAL(5,1) NULL,
  cable_length_cm DECIMAL(5,1) NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  source_definition_id BIGINT UNSIGNED NULL,
  source_version INT UNSIGNED NULL,
  import_count INT UNSIGNED NOT NULL DEFAULT 0,
  hidden_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  KEY ix_definitions_owner (owner_id, updated_at),
  KEY ix_definitions_source (source_definition_id),
  KEY ix_definitions_catalog (hidden_at, import_count, updated_at),
  CONSTRAINT fk_definitions_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_definitions_source FOREIGN KEY (source_definition_id) REFERENCES definitions (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
```

```sql
CREATE TABLE definition_ports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  definition_id BIGINT UNSIGNED NOT NULL,
  port_key CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label VARCHAR(60) NOT NULL,
  shape VARCHAR(32) NOT NULL,
  gender VARCHAR(8) NOT NULL,
  standard VARCHAR(60) NOT NULL,
  position INT UNSIGNED NOT NULL,
  UNIQUE KEY uq_definition_ports_key (definition_id, port_key),
  CONSTRAINT fk_definition_ports_definition FOREIGN KEY (definition_id) REFERENCES definitions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
```

**Interfaces:**
- Consumes: Task 1 の `HttpError` の `$fields`。
- Produces:
  - `App\Definitions\PortShapes::CODES`（`list<string>`）:
    `usb-a`, `usb-b`, `usb-c`, `usb-micro-b`, `usb-mini-b`, `lightning`, `hdmi`, `hdmi-mini`, `hdmi-micro`, `displayport`, `mini-displayport`, `dvi`, `vga`, `rj45`, `rj11`, `sfp`, `ac`, `iec-c13-c14`, `iec-c5-c6`, `iec-c7-c8`, `dc-barrel`, `audio-3.5mm`, `audio-6.35mm`, `rca`, `optical`, `xlr`, `coax-f`, `speaker`, `other`
  - `App\Definitions\DefinitionInput::KINDS = ['device', 'cable', 'adapter']`、`GENDERS = ['male', 'female']`、`FIELDS = ['kind','maker','model','name','purchase_url','manual_url','memo','width_cm','depth_cm','height_cm','cable_length_cm']`、`MAX_PORTS = 100`
  - `DefinitionInput::parse(array $body): array`。整えた値（型 `Input`）を返す。誤りがあれば、**すべての誤りを集めて** `HttpError(422, 'VALIDATION', '入力を確かめてください', $fields)` を投げる。
  - 型 `Port = array{port_key:?string, label:string, shape:string, gender:string, standard:string}`
  - 型 `Input = array{kind:string, maker:string, model:string, name:string, purchase_url:?string, manual_url:?string, memo:string, width_cm:?float, depth_cm:?float, height_cm:?float, cable_length_cm:?float, ports:list<Port>}`

**決まり（DefinitionInput）:**

| 欄 | 決まり | 誤りのときの `fields` のキー |
|---|---|---|
| `kind` | `KINDS` のどれか。必須 | `kind` |
| `name` | 文字列。前後の空白を除いて 1〜200 文字 | `name` |
| `maker`、`model` | 文字列。前後の空白を除いて 0〜100 文字。無ければ `''` | `maker`、`model` |
| `purchase_url`、`manual_url` | null、無い、`''` は null。そのほかは、2048 文字以内、`http://` か `https://` で始まり、`parse_url` でホスト名が取れ、空白と制御文字を含まない | 欄の名前 |
| `memo` | 文字列。2000 文字以内。改行は `\n` にそろえる。無ければ `''` | `memo` |
| `width_cm`、`depth_cm`、`height_cm`、`cable_length_cm` | null か無い、または数値（整数か小数。**文字列は誤り**）。小数 1 桁に丸めた値が 0.1〜9999.9 | 欄の名前 |
| `cable_length_cm` | `kind` が `cable` でなければ、null にする（誤りにしない） | — |
| `ports` | 無ければ `[]`。リスト（`array_is_list`）で、100 個以内 | `ports` |
| `ports[i].port_key` | 無い、null、または `^[0-9a-f]{16}$`。リストの中で重ならない | `ports.<i>.port_key` |
| `ports[i].label` | 前後の空白を除いて 1〜60 文字 | `ports.<i>.label` |
| `ports[i].shape` | `PortShapes::CODES` のどれか | `ports.<i>.shape` |
| `ports[i].gender` | `GENDERS` のどれか | `ports.<i>.gender` |
| `ports[i].standard` | 前後の空白を除いて 0〜60 文字。無ければ `''` | `ports.<i>.standard` |

- 文字数は `mb_strlen`。文字列は、正しい UTF-8 で、制御文字（`memo` の改行とタブを除く）を含まないこと。
- 知らないキーは、無視する。`<i>` は 0 からの番号。
- 文は日本語で、欄ごとに 1 つ（例：「名前を入れてください」「200 文字以内で入れてください」「http:// か https:// で始まる URL を入れてください」）。

- [ ] **Step 1: 失敗するテストを書く**

`DefinitionInputTest`:
- `testMinimalInput`: `{"kind":"device","name":" Dock "}` → `name` が `Dock`、`maker` と `model` と `memo` が `''`、URL と大きさが null、`ports` が `[]`。
- `testFullInput`: すべての欄と、ポート 2 個（片方は `port_key` あり）→ そのまま返る。`port_key` の無いほうは null。
- `testEmojiAndJapanese`: 名前 `USB-C ハブ 🔌`、メモに改行 → そのまま。`\r\n` は `\n` になる。
- `testCableLengthIsDroppedUnlessCable`: `kind: device` で `cable_length_cm: 180` → null。`kind: cable` なら 180.0。
- `testNumbersAreRoundedToOneDecimal`: `12.34` → `12.3`。`12` → `12.0`。
- `testCollectsAllErrors`: `kind` が `tv`、`name` が空、ポートの 3 番目の `shape` が `unknown` → `fields` に `kind`、`name`、`ports.2.shape` の 3 つ。
- データプロバイダで、次のどれも 422 で、期待したキーが `fields` にあること: 名前が 201 文字／名前が空白だけ／名前が配列／`maker` が 101 文字／URL が `javascript:alert(1)`／URL が `ftp://example.com/`／URL が `https://`（ホスト名なし）／URL に空白／URL が 2049 文字／メモが 2001 文字／メモに `\x00`／名前に `\x07`／`width_cm` が `"12"`（文字列）／`width_cm` が 0／`width_cm` が 10000／`width_cm` が true／`ports` がオブジェクト／ポートが 101 個／ポートが文字列／`label` が空／`label` が 61 文字／`gender` が `none`／`port_key` が `XYZ`／同じ `port_key` が 2 回／正しくない UTF-8（`"\xff"`）。
- `testExactLimitsPass`: 名前 200 文字、メモ 2000 文字、ポート 100 個、`width_cm` 0.1 と 9999.9、絵文字 200 個の名前。

`DefinitionTablesTest`（`Tests\Auth\AuthDb::fresh()` で作り直す）:
- `testTablesExist`: `definitions` と `definition_ports` がある。
- `testDeletingUserDeletesDefinitionsAndPorts`。
- `testDeletingSourceKeepsCopyAndClearsSource`: 利用者 A の定義を、利用者 B の行が `source_definition_id` で指す。A の定義を消す → B の行は残り、`source_definition_id` が NULL。
- `testDeletingUserKeepsOthersCopies`: 同じ形で、A の利用者を消す → B の行は残り、`source_definition_id` が NULL。
- `testPortKeyIsUniquePerDefinition`: 同じ定義に同じ `port_key` → 例外。別の定義なら入る。
- `testPortKeyIsCaseSensitive`: `port_key` の列の照合が `ascii_bin`。

`MigrationFilesTest` が、新しい 2 ファイルを通すこと。

- [ ] **Step 2: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "DefinitionInput|DefinitionTables|MigrationFiles"'`
Expected: FAIL（クラスとテーブルが無い）

- [ ] **Step 3: 実装する**

- [ ] **Step 4: 通ることを確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(api): 定義とポートのテーブル、入力の検査"
```

---

### Task 3: 定義の API（登録、表示、直す、消す、探す）

**Files:**
- Create: `api/src/Definitions/Definitions.php`, `api/src/Definitions/DefinitionController.php`, `api/src/Definitions/VersionConflict.php`
- Modify: `api/src/Kernel.php`
- Test: `api/tests/Definitions/DefinitionEndpointTest.php`, `api/tests/Definitions/CatalogEndpointTest.php`, `api/tests/Definitions/ApiCase.php`（2 つのテストが使う補助）

**Interfaces:**
- Consumes: Task 2 の `DefinitionInput::parse`、型 `Input` と `Port`。`Kernel::auth()->requireUser(Request): array`（`id` を持つ）。`Tests\Auth\AuthDb::fresh()`、`Tests\Auth\FakeClock`、`Tests\TestDb`、`Tests\TestHost`。
- Produces（Task 4 が使う）:
  - `App\Definitions\Definitions::__construct(\PDO $pdo, \Closure $clock)`
  - 型 `Row` = `Input` のキー（`ports` の `port_key` は必ず文字列）＋ `id:int, owner_id:int, version:int, source_definition_id:?int, source_version:?int, import_count:int, hidden:bool, updated_at:string`（`updated_at` は `2026-01-01T00:00:00Z` の形）
  - `Definitions::find(int $id): ?array`（`Row` か null）
  - `Definitions::create(int $ownerId, array $input, ?int $sourceId = null, ?int $sourceVersion = null): int`（`port_key` が null のポートには、`bin2hex(random_bytes(8))` を振る。`$sourceId` があれば、同じトランザクションで、その定義の `import_count` を 1 増やす）
  - `Definitions::replace(int $id, int $expectedVersion, array $input, ?int $sourceVersion = null): array`（`Row` を返す。版番号が違えば `VersionConflict` を投げる。`$sourceVersion` が null でなければ、`source_version` をその値にする）
  - `Definitions::countByOwner(int $ownerId): int`、定数 `Definitions::MAX_PER_OWNER = 500`
  - `App\Definitions\DefinitionController::__construct(Definitions $definitions, \App\Auth\AuthController $auth)`。`Kernel` が、`pdoFactory` を使って、呼ばれたときに組み立てる（DB には、必要になるまでつながない）。
  - `DefinitionController::detail(array $row, int $viewerId): array`（応答の `Detail` を作る。Task 4 が使う）
  - `DefinitionController::visible(int $id, int $viewerId): array`（`Row` を返す。無い、または、隠されていて持ち主でない → 404 `NOT_FOUND`）、`DefinitionController::owned(int $id, int $viewerId): array`（`visible` に加えて、持ち主でない → 403 `FORBIDDEN`）
  - `Tests\Definitions\ApiCase`（抽象。`TestCase` を継ぐ）: `setUp` で DB を作り直し、`Kernel` を作る。`login(string $email): array{id:int, cookies:array}`（`/auth/dev-login` を使う）、`call(string $method, string $path, ?array $body = null, array $cookies = [], array $query = []): Response`（Host と独自のヘッダを付ける）、`sample(array $over = []): array`（登録できる本文）。

**決まり（replace）:**
- 1 つのトランザクション。定義の行を `SELECT … FOR UPDATE` で読み、版番号を比べる。
- ポートは、`port_key` で突き合わせる。**あるものは行を UPDATE し、無いものは INSERT し、入力に無いものは DELETE する。行の id を変えない**（後の区切りで、結線がこの行を指す）。`position` は、入力の並びの順（0 から）。
- 内容（`FIELDS` の値と、ポートの並び・`port_key`・4 つの属性）が、いまと 1 つも違わなければ、`version` と `updated_at` を変えない。違えば、`version` を 1 増やし、`updated_at` を時計の時刻にする。
- `source_version` の更新は、内容が変わらなくても行う（版番号は増やさない）。

**API（パスは `/api` の下。どれも、ログインが要る。無ければ 401 `UNAUTHENTICATED`）:**

| メソッドとパス | 本文・問い合わせ | 成功 | 失敗 |
|---|---|---|---|
| `GET /definitions` | — | 200 `{"definitions":[Summary…]}`。自分の定義のすべて。`updated_at` の新しい順 | — |
| `POST /definitions` | `Input` | 201 `{"definition": Detail}` | 422 `VALIDATION`、409 `TOO_MANY`（500 個ある） |
| `GET /definitions/{id}` | — | 200 `{"definition": Detail}` | 404 `NOT_FOUND` |
| `PUT /definitions/{id}` | `Input` ＋ `version`（整数） | 200 `{"definition": Detail}` | 422、404、403 `FORBIDDEN`、409 `VERSION_CONFLICT` |
| `DELETE /definitions/{id}` | — | 200 `{"ok":true}` | 404、403 `FORBIDDEN` |
| `GET /catalog` | `q`、`kind`、`page` | 200 `{"definitions":[Summary…],"page":数値,"has_more":真偽値}` | 422（`kind` が違う、`page` が 1〜100 の整数でない、`q` が 100 文字を超える） |

- `{id}` が、1〜18 桁の数字でなければ 404。
- `PUT` の `version` が整数でなければ 422（`fields.version`）。`PUT` のポートの `port_key` が、その定義に無い値なら 422（`fields` のキーは `ports.<i>.port_key`）。
- `GET /catalog`: 隠されていない定義のすべて（自分のものも含む）。`q` を空白（全角の空白を含む）で区切り、5 語まで。それぞれの語が、`maker`、`model`、`name` を空白でつないだ文字列に含まれること（`LIKE`。語の中の `\`、`%`、`_` は、文字として探す）。`kind` があれば絞る。並びは、`import_count` の大きい順、`updated_at` の新しい順、`id` の大きい順。1 ページ 30 件。

**応答の形:**

```
Port    = {"port_key","label","shape","gender","standard"}
Source  = {"id":数値,"version":覚えている版番号,"latest_version":相手のいまの版番号,"has_update":真偽値}
Summary = {"id","kind","maker","model","name","port_count","version","updated_at","import_count",
           "mine":真偽値,"hidden":真偽値,"source":Source または null,"my_copy_ids":[数値…]}
Detail  = Summary から port_count を除いたもの ＋ {"purchase_url","manual_url","memo","width_cm","depth_cm",
           "height_cm","cable_length_cm","ports":[Port…],"copies":[Copy…]}
Copy    = {"id","version","port_count","updated_at"}
```

- `source` は、自分の定義で、取り込み元の定義が残っているときだけ。ほかの人の定義では、いつも null（系統を見せない）。`has_update` は、`latest_version > version`。
- `my_copy_ids` は、ほかの人の定義のとき、それを取り込み元とする自分の定義の id。自分の定義では `[]`。
- `copies` は、自分の定義のとき、それを取り込み元とする、隠されていない定義（50 件まで。`updated_at` の新しい順）。ほかの人の定義では `[]`。
- `hidden` は、自分の定義のときだけ true になりうる。
- 大きさは、JSON の数値（`12.5`）か null。
- `owner_id` は、どの応答にも入れない。

- [ ] **Step 1: 失敗するテストを書く**

`DefinitionEndpointTest`（`ApiCase` を継ぐ。利用者 A と B）:
- `testNeedsLogin`: 上の 6 つの経路が、Cookie なしで 401。
- `testCreateAndGet`: 201。`version` 1、`mine` true、`source` null、`import_count` 0、ポートに 16 文字の 16 進の `port_key`。`GET` で同じ内容。
- `testCreateValidationError`: 名前なし → 422、`fields.name` がある。行が増えない。
- `testListReturnsOnlyMine`: A が 2 個、B が 1 個 → A の一覧は 2 個。`port_count` が合う。
- `testUpdateBumpsVersion`: 名前を変えて PUT → `version` 2、`updated_at` が時計の新しい時刻。
- `testUpdateWithoutChangeKeepsVersion`: 読んだ内容をそのまま PUT → `version` 1 のまま、`updated_at` も同じ。
- `testUpdateKeepsPortRowsAndKeys`: ポート 3 個のうち、1 個の表示名を変え、1 個を消し、1 個を足し、残りの順を入れ替える → 残ったポートの `port_key` と、テーブルの行の id が変わらない。新しいポートに新しい `port_key`。応答の並びが、送った順。
- `testUpdateWithStaleVersionIs409`: `version` 1 で 2 回 PUT（内容を変えて）→ 2 回目は 409 `VERSION_CONFLICT`。内容は 1 回目のまま。
- `testUpdateWithUnknownPortKeyIs422`、`testUpdateWithoutVersionIs422`。
- `testOthersCanReadButNotWrite`: B が A の定義を `GET` → 200、`mine` false。`PUT` と `DELETE` → 403 `FORBIDDEN`。内容は変わらない。
- `testResponseForOthersHidesOwner`: B が受け取った本文（JSON の文字列）に、`owner`、A のメールアドレス、A の名前が含まれない。
- `testHiddenDefinitionIsVisibleOnlyToOwner`: テーブルで `hidden_at` を入れる → A には 200 で `hidden` true。B には 404。
- `testDelete`: 200。`GET` は 404。ポートの行も無い。
- `testNonNumericIdIs404`: `/definitions/abc`、`/definitions/0x1`、`/definitions/12345678901234567890` → 404。
- `testLimitPerOwner`: テーブルに 500 行を直接入れてから `POST` → 409 `TOO_MANY`。
- `testDeleteAccountRemovesDefinitions`: A が `DELETE /me` → A の定義とポートの行が無い。

`CatalogEndpointTest`:
- `testFindsOthersAndMine`: A の定義 1 個、B の定義 1 個 → A が探すと 2 個。`mine` が正しい。
- `testAllWordsMustMatch`: `Anker` の `PowerExpand`、`Anker` の `Nano` → `q=anker nano` で 1 個（大文字と小文字を区別しない）。全角の空白で区切っても同じ。
- `testWildcardsAreLiteral`: 名前に `100%` を含む定義と、含まない定義 → `q=%` で 1 個。`q=_` で、`_` を含むものだけ。
- `testKindFilter`、`testHiddenIsExcluded`。
- `testOrderAndPaging`: 31 個 → 1 ページ目は 30 個で `has_more` true、2 ページ目は 1 個で false。`import_count` の大きいものが先。
- `testInvalidQueryIs422`: `kind=tv`、`page=0`、`page=abc`、`page=101`、101 文字の `q`。
- `testMyCopyIds`: テーブルで、A の定義が B の定義を取り込み元として指す → A の検索の結果で、B の定義の `my_copy_ids` に A の定義の id。
- `testResponseHidesOwner`: 本文に、`owner`、B のメールアドレス、B の名前が含まれない。

- [ ] **Step 2: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "DefinitionEndpoint|CatalogEndpoint"'`
Expected: FAIL（経路が無く 404）

- [ ] **Step 3: 実装する**

- [ ] **Step 4: 通ることを確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(api): 定義の登録、表示、変更、削除、検索"
```

---

### Task 4: 取り込み（写しを作る、差分を見る、選んで取り込む）

**Files:**
- Create: `api/src/Definitions/DefinitionDiff.php`, `api/src/Definitions/ImportController.php`
- Modify: `api/src/Kernel.php`
- Test: `api/tests/Definitions/DefinitionDiffTest.php`, `api/tests/Definitions/ImportEndpointTest.php`

**Interfaces:**
- Consumes: Task 3 の `Definitions`（`find`、`create`、`replace`、`countByOwner`、`MAX_PER_OWNER`）、`VersionConflict`、`DefinitionController`（`detail`、`visible`、`owned`）、`Tests\Definitions\ApiCase`。Task 2 の `DefinitionInput`（`FIELDS`、`parse`、`MAX_PORTS`）。
- Produces:
  - `App\Definitions\DefinitionDiff::between(array $mine, array $other): array`（`Row` を 2 つ受け取り、型 `Diff` を返す。DB に触れない）
  - `DefinitionDiff::apply(array $mine, array $other, array $selection): array`（`Input` を返す。選んだものが差分に無ければ `HttpError(422, 'VALIDATION', …, $fields)`）
  - 型 `Diff = array{fields:list<array{field:string, mine:mixed, other:mixed}>, ports:array{added:list<Port>, changed:list<array{port_key:string, mine:Port, other:Port}>, missing:list<array{port:Port, in_use:bool}>}, matched:int, empty:bool}`
  - 型 `Selection = array{fields:list<string>, add_ports:list<string>, update_ports:list<string>, remove_ports:list<string>}`

**決まり（差分。相手のいまの内容と、自分のいまの内容を比べる）:**
- `fields`: `DefinitionInput::FIELDS` の順に、値が違うものだけ。大きさは、10 倍して丸めた整数で比べる。null と値は、違うとみなす。
- `ports.added`: 相手にあって自分に無い `port_key`（相手の並びの順）。
- `ports.changed`: 両方にあり、`label`、`shape`、`gender`、`standard` のどれかが違うもの。並び順の違いは、差分にしない。
- `ports.missing`: 自分にあって相手に無いもの。`in_use` は、いつも false（区切り 5 で、結線で使っているかを入れる）。
- `matched`: 両方にある `port_key` の数。`empty`: 上の 4 つがすべて空。

**決まり（適用）:**
- `fields` で選んだ欄を、相手の値にする。
- `update_ports` で選んだポートの 4 つの属性を、相手の値にする（位置は変えない）。
- `remove_ports` で選んだポートを除く。`in_use` が true のものは選べない（422）。
- `add_ports` で選んだポートを、相手の `port_key` のまま、末尾に足す（相手の並びの順）。
- 結果を `DefinitionInput::parse` に通す（ポートが 100 個を超える、種類が変わってケーブルの長さが要らなくなる、などを同じ決まりで扱う）。
- 選んだものが差分に無い、または型が違う → 422。`fields` のキーは `fields`、`add_ports`、`update_ports`、`remove_ports`。

**API（どれも、ログインが要る）:**

| メソッドとパス | 本文・問い合わせ | 成功 | 失敗 |
|---|---|---|---|
| `POST /definitions/{id}/copy` | — | 201 `{"definition": Detail}`（自分の新しい写し） | 404（無い、隠されている）、409 `OWN_DEFINITION`、409 `TOO_MANY` |
| `GET /definitions/{id}/diff` | `other`（相手の定義の id） | 200 `{"mine":{"id","version"},"other":{"id","version","kind","maker","model","name"},"is_source":真偽値,"diff": Diff}` | 404（`{id}` か `other` が無い、隠されている）、403（`{id}` が自分のものでない）、422（`other` が数字でない、`{id}` と同じ） |
| `POST /definitions/{id}/merge` | `{"version","other_id","other_version","fields":[…],"add_ports":[…],"update_ports":[…],"remove_ports":[…]}` | 200 `{"definition": Detail}` | 404、403、422、409 `VERSION_CONFLICT`（自分の版番号が違う）、409 `OTHER_CHANGED`（相手の版番号が違う） |

- 写し：相手の内容とポート（`port_key` を引き継ぐ）で、自分の定義を作る。`version` は 1、取り込み元は相手の id、覚える版番号は相手のいまの版番号。相手の `import_count` が 1 増える。
- `is_source`: `other` が、自分の定義の取り込み元として覚えている定義か。
- 取り込み：差分を計算し直し、選んだものを適用して保存する。`is_source` のときは、**何も選ばなくても**、覚えている版番号を相手のいまの版番号に進める。そうでなければ、取り込み元の記録を変えない。
- 相手は、隠されていなければ、だれの定義でもよい（自分の、ほかの定義でもよい）。
- 差分と取り込みの応答に、相手の持ち主を示すものを入れない。

- [ ] **Step 1: 失敗するテストを書く**

`DefinitionDiffTest`（配列だけで試す）:
- `testIdenticalIsEmpty`: `empty` true、`matched` がポートの数。
- `testFieldDifferences`: 名前、メモ、`width_cm`（null と 12.5）、`purchase_url` が違う → その 4 つが、`FIELDS` の順で出る。
- `testDecimalNoise`: `12.5` と `12.50000001` は、差分にしない。
- `testPortAddedChangedMissing`: 相手に新しい 1 個、共通の 1 個は規格が違う、自分だけの 1 個 → それぞれ 1 件。`in_use` は false。
- `testPortOrderAloneIsNotADifference`。
- `testNoMatchingKeys`: 両方にポートがあり、キーが 1 つも合わない → `matched` 0、相手のすべてが `added`、自分のすべてが `missing`。
- `testApplySelectedOnly`: 名前だけを選ぶ → 名前は相手の値、メモは自分のまま。ポートは変わらない。
- `testApplyPorts`: 足す、変える、除くを 1 つずつ選ぶ → 足したものは末尾で相手の `port_key`、変えたものは位置がそのまま、除いたものは無い。
- `testApplyNothingReturnsMine`。
- `testApplyRejectsUnknownSelection`: 差分に無い欄、差分に無い `port_key`、`fields` が文字列 → 422、期待したキー。
- `testApplyOver100PortsIs422`: 自分が 60 個、相手の新しい 50 個をすべて選ぶ → 422（`fields.ports`）。
- `testApplyKindChangeDropsCableLength`: 自分がケーブル（長さあり）、相手が機器。種類だけを選ぶ → `cable_length_cm` が null。

`ImportEndpointTest`（`ApiCase`。A が持ち主、B が取り込む人）:
- `testCopy`: 201。B の定義で、`mine` true、`version` 1、`source.id` が A の定義、`source.version` が A の版番号、`has_update` false。ポートの `port_key` が A と同じ。A の定義の `import_count` が 1。
- `testCopyOwnIs409`、`testCopyHiddenIs404`、`testCopyMissingIs404`。
- `testCopyTwiceMakesTwoCopies`: 2 回 → 2 個できる。`import_count` は 2。A から見た `copies` に 2 件。B が A の定義を見ると `my_copy_ids` に 2 個。
- `testCopyLimit`: B の行が 500 個 → 409 `TOO_MANY`、`import_count` は増えない。
- `testHasUpdateAfterSourceChanges`: A が名前を変える → B の一覧と表示で `has_update` true、`latest_version` 2。
- `testDiffShowsSourceChanges`: A が名前を変え、ポートを足す。B は自分のメモを変える → 差分の `fields` に名前とメモ、`added` に 1 件、`is_source` true。
- `testMergeSelected`: 名前とポートを選んで取り込む → B の定義の名前とポートが変わり、メモは B のまま、`version` が 2、`has_update` false、`source.version` が A のいまの版番号。
- `testMergeNothingStillAdvancesSourceVersion`: 何も選ばずに取り込む → 内容と `version` は変わらず、`has_update` が false になる。
- `testMergeFromNonSourceKeepsSource`: B の写し（取り込み元は A の定義）に、C の別の定義から取り込む → 内容は変わるが、`source.id` と `source.version` は変わらない。応答の `is_source` は false だった。
- `testMergeWithStaleOtherVersionIs409`: 差分を見た後に A がもう 1 回直す。古い `other_version` で取り込む → 409 `OTHER_CHANGED`。B の定義は変わらない。
- `testMergeWithStaleOwnVersionIs409`: `VERSION_CONFLICT`。
- `testMergeIntoOthersIs403`: B が、A の定義を取り込み先にする → 403。`testDiffOfOthersIs403`。
- `testMergeFromHiddenIs404`、`testDiffWithSelfIs422`、`testDiffWithNonNumericOtherIs422`。
- `testReverseDirection`: A が、B の写し（B が直したもの）を相手にして、自分の定義に取り込む → 取り込める。A の定義の `source` は null のまま。
- `testSourceDeletedClearsSource`: A が定義を消す → B の写しは残り、`source` が null。
- `testOwnerDeletesAccountKeepsCopies`: A が `DELETE /me` → B の写しは残り、`source` が null。
- `testResponsesHideOwner`: 写し、差分、取り込みの応答の本文に、`owner`、A のメールアドレス、A の名前が含まれない。

- [ ] **Step 2: 失敗を確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter "DefinitionDiff|ImportEndpoint"'`
Expected: FAIL（クラスと経路が無い）

- [ ] **Step 3: 実装する**

- [ ] **Step 4: 通ることを確かめる。3 つの版の PHP で通す**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る

CI は PHP 8.3、8.4、8.5 で PHPUnit を実行している。`.github/workflows/ci.yml` を読んで、新しいテストがその対象に入ることを確かめる（設定の変更は要らないはず。要るなら直す）。

- [ ] **Step 5: smoke に足す**

`scripts/smoke.sh`:
- `GET /api/definitions`（ログインなし）が 401 で `"code":"UNAUTHENTICATED"`。
- `/_ops/echo` の「現実的な本文」に、定義の本文を 1 つ足す（日本語の製品名、`&` と `#` を含む URL、改行のあるメモ、ポート 3 個。合否にする）。
- `SMOKE_DEV_LOGIN=present` のとき：代替のログインの後、`POST /api/definitions` が 201、`GET /api/catalog?q=` がその名前を含む、`DELETE /api/definitions/<id>` が 200。その後に、これまでどおり利用者を消す。

Run: `scripts/test.sh`
Expected: exit 0

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(api): 定義の写し、差分、選んで取り込む"
```

---

### Task 5: 画面の土台（ページの切り替え、データの取得、持ち越しの直し）

**Files:**
- Modify: `web/package.json`, `web/pnpm-lock.yaml`, `web/vite.config.ts`（Vitest の環境）、`web/src/main.tsx`, `web/src/App.tsx`, `web/src/index.css`
- Modify: `web/src/api/client.ts`, `web/src/api/session.ts`, `web/src/auth/google.ts`, `web/src/auth/SignIn.tsx`
- Create: `web/src/app/Layout.tsx`, `web/src/app/routes.tsx`, `web/src/app/queryClient.ts`, `web/src/app/useMe.ts`, `web/src/app/AccountPage.tsx`, `web/src/test/setup.ts`, `web/src/test/render.tsx`
- Test: `web/src/api/client.test.ts`, `web/src/auth/google.test.ts`, `web/src/auth/SignIn.test.tsx`, `web/src/app/App.test.tsx`
- Modify: `README.md`（入れたライブラリ）

**Interfaces:**
- Consumes: `apiFetch`、`ApiFailure`、`fetchMe`、`messageFor`、`loadGoogleScript`、`renderGoogleButton`、`SignIn`、`Account`、`DevSignIn`。
- Produces:
  - 依存: `react-router`、`@tanstack/react-query`、`zod`。開発用: `@testing-library/react`、`@testing-library/user-event`、`@testing-library/jest-dom`、`jsdom`。
  - `ApiError` に `fields: Record<string, string>`（無ければ `{}`）。
  - `apiFetch`: 403 で、本文がこのアプリの誤りの形でないとき、`code: 'BLOCKED'`（サーバの手前の防御が止めた）。
  - `messageFor` に足す: `BLOCKED`「保存できませんでした。入力した文に、サーバの防御のしくみが攻撃と見なす並び（SQL の文、HTML のタグなど）が含まれている可能性があります。言い回しを変えて試してください」、`VERSION_CONFLICT`「ほかの画面で、この定義が変更されています。読み込み直してください」、`OTHER_CHANGED`「相手の定義が、いま変更されました。差分を見直してください」、`FORBIDDEN`「この操作は、できません」、`NOT_FOUND`「見つかりません」、`TOO_MANY`「登録できる数の上限です」、`OWN_DEFINITION`「自分の定義は、取り込めません」、`VALIDATION`「入力を確かめてください」。
  - `createQueryClient(): QueryClient`（`retry` は、`NETWORK` のときだけ 1 回。どの問い合わせ・更新でも、`UNAUTHENTICATED` を受け取ったら、`['me']` のデータの `user` を null にする）
  - `useMe()`: `['me']` の問い合わせ（`fetchMe`）。
  - `AppRoutes`（`routes.tsx`）: 経路の一覧。Task 6 と Task 7 が、ここにページを足す。
  - `renderWithProviders(ui, { route?: string, me?: Me })`（`test/render.tsx`）: テスト用に、`QueryClientProvider` と、メモリの上のルーターで包んで描く。
  - `renderGoogleButton` は、同じクライアント ID での `initialize` を、ページにつき 1 回だけ呼ぶ（コールバックは、最後に渡したものが呼ばれる）。

**経路と画面の決まり:**

| パス | 画面 |
|---|---|
| `/` | `/definitions` へ移る |
| `/definitions`、`/definitions/new`、`/definitions/:id`、`/definitions/:id/edit`、`/definitions/:id/merge`、`/catalog` | Task 6 と Task 7 で作る。この Task では、見出しだけの仮のページ |
| `/account` | これまでの `Account`（名前、メールアドレス、画像、ログアウト、退会） |
| そのほか | 「ページが見つかりません」と、`/definitions` へのリンク |

- 起動したら `useMe`。待つ間は「確認中…」。失敗したら、文と「やり直す」。
- ログインしていなければ、どのパスでも `SignIn`（と、開発用のサーバでは `DevSignIn`）を出す。**URL は変えない。**ログインすると、そのパスの画面が出る。
- ログインしていれば、`Layout`（上にアプリの名前と、「定義」「探す」「アカウント」のリンク。いまのページのリンクに `aria-current="page"`。下に `release`）の中に、ページを出す。幅 390px でも、リンクが折り返して使える。
- `DevSignIn` は、これまでどおり `import.meta.env.DEV ? lazy(...) : null`。
- `SignIn`: スクリプトを読めなかったとき、「Google のログインを読み込めません」の下に「もう一度試す」のボタンを出す。押すと、読み込みをやり直す。
- ログアウトと退会の後は、`['me']` 以外の問い合わせの結果を捨てる（前の利用者のデータを、次の利用者に見せない）。

- [ ] **Step 1: ライブラリを入れ、入れた版の文書を読む**

Run: `NODE_OPTIONS=--dns-result-order=ipv4first pnpm --dir web add react-router @tanstack/react-query zod && NODE_OPTIONS=--dns-result-order=ipv4first pnpm --dir web add -D @testing-library/react @testing-library/user-event @testing-library/jest-dom jsdom`

入った版を報告に書く。React Router と TanStack Query は、入った版の公式の文書（導入、テストのしかた、前の版からの移行）を読む。Vitest の環境は、部品のテスト（`*.test.tsx`）だけ jsdom にし、これまでのテスト（`*.test.ts`）は変えない。

- [ ] **Step 2: 失敗するテストを書く**

`client.test.ts` に足す: 422 で `error.fields` がある → `ApiFailure.error.fields` に入る。無ければ `{}`。403 で本文が HTML → `code: 'BLOCKED'`。403 で本文が `{"error":{"code":"CSRF",…}}` → `CSRF`。

`google.test.ts` に足す: `renderGoogleButton` を同じクライアント ID で 2 回呼ぶ → `initialize` は 1 回、`renderButton` は 2 回。2 回目に渡したコールバックが呼ばれる。

`SignIn.test.tsx`: スクリプトの読み込みが失敗 → 文とボタンが出る。ボタンを押すと、もう 1 回読み込みを試し、成功すれば Google のボタンの入れ物が出る。クライアント ID が空 → 「設定されていません」。

`App.test.tsx`（`fetch` のにせもの）:
- ログインしていない状態で `/definitions/5` を開く → `SignIn` が出て、パスは `/definitions/5` のまま。
- ログインしている状態で `/` → `/definitions` に移り、リンク「定義」に `aria-current`。
- `/nowhere` → 「ページが見つかりません」。
- `/account` → 名前とメールアドレス。ログアウトを押す → `SignIn` が出る。
- どこかの問い合わせが 401 `UNAUTHENTICATED` → `SignIn` が出る。
- `/api/me` が失敗 → 「サーバにつながりません」と「やり直す」。

Run: `pnpm --dir web exec vitest run`
Expected: FAIL

- [ ] **Step 3: 実装する**

- [ ] **Step 4: 通ることを確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint && pnpm --dir web build && grep -rl 'dev-login' web/dist/assets | wc -l`
Expected: すべて通る。最後の数は `0`。ビルドの出力に出る、JavaScript の大きさ（gzip の後）を報告に書く。

Run: `scripts/test.sh`
Expected: exit 0（これまでの e2e の 12 件が通る。画面の文やボタンの名前を変えたなら、e2e を合わせて直す）

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(web): ページの切り替えとデータの取得の土台。ログインの読み込みのやり直し"
```

---

### Task 6: 画面（自分の定義の一覧、登録、表示、変更、削除）

**Files:**
- Create: `web/src/definitions/types.ts`, `web/src/definitions/api.ts`, `web/src/definitions/portShapes.ts`, `web/src/definitions/standards.ts`, `web/src/definitions/format.ts`, `web/src/definitions/form.ts`
- Create: `web/src/definitions/MyDefinitionsPage.tsx`, `web/src/definitions/DefinitionPage.tsx`, `web/src/definitions/DefinitionFormPage.tsx`, `web/src/definitions/DefinitionForm.tsx`, `web/src/definitions/PortsEditor.tsx`
- Modify: `web/src/app/routes.tsx`, `web/src/index.css`
- Test: `web/src/definitions/types.test.ts`, `web/src/definitions/portShapes.test.ts`, `web/src/definitions/form.test.ts`, `web/src/definitions/format.test.ts`, `web/src/definitions/DefinitionForm.test.tsx`, `web/src/definitions/MyDefinitionsPage.test.tsx`, `web/src/definitions/DefinitionPage.test.tsx`

**Interfaces:**
- Consumes: Task 3 の API と応答の形。Task 5 の `apiFetch`、`ApiFailure`、`messageFor`、`AppRoutes`、`renderWithProviders`。
- Produces（Task 7 が使う）:
  - `types.ts`: zod のスキーマと型 `Port`、`Source`、`Summary`、`Detail`、`Copy`、`Kind`（Task 3 の「応答の形」のとおり）。
  - `api.ts`: `listMine(): Promise<Summary[]>`、`getDefinition(id: number): Promise<Detail>`、`createDefinition(input: DefinitionInput): Promise<Detail>`、`updateDefinition(id: number, version: number, input: DefinitionInput): Promise<Detail>`、`deleteDefinition(id: number): Promise<void>`。応答は、zod で確かめる（形が違えば `ApiFailure`、`code: 'UNKNOWN'`）。問い合わせのキーは `definitionKeys.mine()`、`definitionKeys.detail(id)`、`definitionKeys.catalog(params)`。
  - `portShapes.ts`: `PORT_SHAPES: readonly { code: string; label: string }[]`（コードは、`api/src/Definitions/PortShapes.php` と同じ並び）、`shapeLabel(code: string): string`（知らないコードは、コードのまま）。
  - `format.ts`: `kindLabel(kind)`（`機器`、`ケーブル`、`アダプタ`）、`genderLabel(gender)`（`オス`、`メス`）、`titleOf({maker, model, name})`（空でないものを空白でつなぐ）、`formatCm(n: number | null)`（`12.5 cm`、null は `—`）、`formatDate(iso)`（`2026/01/01`）。
  - `<PortList ports={Port[]} />`（`DefinitionPage.tsx` から export。表示名、形、オスとメス、規格の表）。

**ポートの形の表示名:** USB-A、USB-B、USB-C、USB Micro-B、USB Mini-B、Lightning、HDMI、Mini HDMI、Micro HDMI、DisplayPort、Mini DisplayPort、DVI、VGA、LAN（RJ45）、電話線（RJ11）、SFP、AC（コンセント）、AC 3 ピン（C13/C14）、AC ミッキー型（C5/C6）、AC メガネ型（C7/C8）、DC ジャック、3.5mm ステレオ、6.35mm 標準、RCA、光デジタル、XLR、アンテナ（F 型）、スピーカー端子、その他。

**規格の候補（`standards.ts`。`<datalist>` で出す。自由に入力できる）:** USB 2.0、USB 3.2 Gen 1、USB 3.2 Gen 2、USB4、Thunderbolt 3、Thunderbolt 4、Thunderbolt 5、USB PD 100W、USB PD 240W、HDMI 2.0、HDMI 2.1、DisplayPort 1.4、DisplayPort 2.1、1000BASE-T、2.5GBASE-T、10GBASE-T、PoE、PoE+。

**画面の決まり:**
- `/definitions`（一覧）: 自分の定義を、種類の印、名前（`titleOf`）、ポートの数、直した日で並べる。取り込み元に更新があるものには「更新があります」の印（Task 7 で、差分の画面へのリンクにする）。「新しく登録する」のリンク。1 つも無ければ、「まだ、定義がありません」と、登録と「探す」へのリンク。
- `/definitions/new` と `/definitions/:id/edit`（フォーム）:
  - 欄：種類（ラジオ）、メーカー、型番、製品名（必須）、購入のリンク、マニュアルのリンク、メモ、幅・奥行き・高さ（cm）、ケーブルの長さ（cm。種類がケーブルのときだけ出す）。
  - ポート：行ごとに、表示名、形（選ぶ）、オスとメス（選ぶ）、規格（候補つきの入力）。「ポートを足す」「消す」「上へ」「下へ」。「このポートを複製」（表示名の末尾の数字を 1 増やす。数字が無ければ `2` を付ける。新しいポートとして足す）。
  - すべての入力に、見えるラベルを付ける。ポートの行の入力は、`aria-label` に行の番号を入れる（例：「ポート 2 の表示名」）。
  - 保存すると、定義の表示へ移る。待つ間は、ボタンを無効にする。
  - 422 のときは、`error.fields` の文を、その欄の下に出す（`ports.2.label` は、3 行目の表示名の下）。最初の誤りの欄に、フォーカスを移す。欄に結び付かない誤りは、フォームの上に `messageFor` の文を出す。
  - 送る前に、画面でも確かめる：製品名が空、数値でない大きさ。サーバと同じ文を出す。細かい決まりは、サーバに任せる。
  - 大きさの欄は、文字として入力を持ち、送るときに数値にする（空は null）。全角の数字は、半角にする。
  - 変更では、読んだときの `version` を送る。409 のときは、文と「読み込み直す」を出す（入力は消さない）。
  - ほかの人の定義の変更のページを開いたら、定義の表示へ移す。
- `/definitions/:id`（表示）: 種類、名前、メーカー、型番、リンク（`http://` か `https://` で始まるときだけリンクにする。`target="_blank"`、`rel="noopener noreferrer nofollow"`）、メモ（改行を保つ）、大きさ、ポートの表、版番号、直した日、取り込まれた回数。
  - 自分の定義：「変更する」「削除する」（「この定義を消します。元に戻せません」と出して、もう 1 回押させる）。消したら、一覧へ。
  - 無い定義：「見つかりません」と、一覧へのリンク。
  - 利用者が入れた文字は、React に任せて文字として出す（`dangerouslySetInnerHTML` を使わない）。
- 保存、削除の後は、関係する問い合わせ（一覧、その定義）を取り直す。

- [ ] **Step 1: 失敗するテストを書く**

- `portShapes.test.ts`: `api/src/Definitions/PortShapes.php` を読み、`CODES` の中の文字列を取り出して、`PORT_SHAPES` のコードと、数も並びも同じであること（2 つの一覧が、ずれないようにする）。表示名に、重なりと空が無い。
- `types.test.ts`: Task 3 の形の `Detail` と `Summary` が通る。`source` が null でも、オブジェクトでも通る。`ports` が無い、`version` が文字列 → 通らない。
- `format.test.ts`: `titleOf`（メーカーだけ空、すべてある）、`formatCm(12.5)`、`formatCm(null)`、`kindLabel`、知らない形のコード。
- `form.test.ts`（フォームの状態と、送る値との変換。部品と切り離した関数）: `toInput(state)` が、空の大きさを null に、`"12.5"` を 12.5 に、`"１２"` を 12 に、`"abc"` を誤りにする。`fromDetail(detail)` と `toInput` の往復で、内容が変わらない。`duplicatePort` が、`HDMI 1` → `HDMI 2`、`LAN` → `LAN 2`、`port_key` なし。`movePort` の上端と下端。`fieldErrorTarget('ports.2.label')` が、行と欄を返す。
- `DefinitionForm.test.tsx`: 製品名を空のまま保存 → 「製品名を入れてください」が出て、送信の関数が呼ばれない。種類をケーブルにすると、長さの欄が出る。機器に戻すと消え、送る値は null。ポートを 2 個足して入力し、保存 → 送信の関数が、期待した `ports` で呼ばれる。サーバの 422（`ports.1.label`）を渡す → 2 行目の表示名の下に文が出て、その欄にフォーカスがある。409 → 文と「読み込み直す」。入力は残る。
- `MyDefinitionsPage.test.tsx`: 2 個 → 2 行。`has_update` のものに「更新があります」。0 個 → 空のときの文。取得の失敗 → 文と「やり直す」。
- `DefinitionPage.test.tsx`: 自分の定義 → 「変更する」と「削除する」が出る。ほかの人の定義 → どちらも出ない。リンクが `javascript:alert(1)` の定義（サーバは断るが、念のため）→ リンクにならず、文字として出る。メモの `<b>x</b>` が、文字として出る。削除 → 確認の文 → もう 1 回 → 削除の関数が呼ばれ、一覧へ移る。404 → 「見つかりません」。

Run: `pnpm --dir web exec vitest run`
Expected: FAIL

- [ ] **Step 2: 実装する**

- [ ] **Step 3: 通ることを確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint && pnpm --dir web build`
Expected: すべて通る

- [ ] **Step 4: 開発用のサーバで、目で確かめる**

`scripts/dev.sh` で起動し、Playwright のイメージ（`compose.yaml` の `e2e` と同じもの）で、一覧（空と、3 個あるとき）、登録のフォーム（ポート 4 個、誤りが出ているとき）、表示のページを、幅 1280 と 390 で画像に撮って読む。文字の重なり、はみ出し、押せないボタンが無いこと。見えたものを報告に書く。確認のために作った利用者と定義は、消す。

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(web): 定義の一覧、登録、表示、変更、削除"
```

---

### Task 7: 画面（探す、取り込む、更新を選んで取り込む）

**Files:**
- Modify: `web/src/definitions/api.ts`, `web/src/definitions/types.ts`, `web/src/definitions/DefinitionPage.tsx`, `web/src/definitions/MyDefinitionsPage.tsx`, `web/src/app/routes.tsx`, `web/src/index.css`
- Create: `web/src/definitions/CatalogPage.tsx`, `web/src/definitions/MergePage.tsx`, `web/src/definitions/merge.ts`
- Test: `web/src/definitions/merge.test.ts`, `web/src/definitions/CatalogPage.test.tsx`, `web/src/definitions/MergePage.test.tsx`, `web/src/definitions/DefinitionPage.test.tsx`

**Interfaces:**
- Consumes: Task 4 の API（`copy`、`diff`、`merge`）と、Task 3 の `GET /catalog`。Task 6 の `types.ts`、`api.ts`、`format.ts`、`PortList`、`renderWithProviders`。
- Produces:
  - `api.ts` に足す: `searchCatalog({ q, kind, page }): Promise<{ definitions: Summary[]; page: number; has_more: boolean }>`、`copyDefinition(id): Promise<Detail>`、`getDiff(id, otherId): Promise<DiffResponse>`、`mergeDefinition(id, body: MergeBody): Promise<Detail>`。
  - `types.ts` に足す: `Diff`、`DiffResponse`、`MergeBody`（Task 4 の形のとおり）。
  - `merge.ts`: `emptySelection()`、`toggle(selection, group, key)`、`selectAll(diff)`（`in_use` のポートは選ばない）、`toMergeBody(response, selection): MergeBody`、`fieldLabel(field): string`（`製品名`、`メーカー`、`幅` など）。

**画面の決まり:**
- `/catalog`（探す）: 語の入力、種類の絞り込み（すべて、機器、ケーブル、アダプタ）、「探す」のボタン。語と種類とページは、URL の問い合わせ（`?q=…&kind=…&page=…`）に持つ（戻るボタンと再読み込みで、同じ結果になる）。開いた直後は、語なしの結果を出す。結果は、種類、名前、ポートの数、直した日、取り込まれた回数。自分の定義には「自分の定義」、写しを持っている定義には「取り込み済み」の印。「前へ」「次へ」。1 件も無ければ、「見つかりません。自分で登録できます」と、登録へのリンク。**持ち主は、どこにも出さない。**
- `/definitions/:id`（表示）に足す:
  - ほかの人の定義：「取り込む」のボタン。押すと、自分の写しができ、その表示へ移る。すでに写しがあるとき（`my_copy_ids` が空でない）は、ボタンの代わりに、「この定義は、取り込み済みです」と、写しへのリンク、「写しに、この定義の内容を取り込む」（差分の画面へ）、「もう 1 つ写しを作る」を出す。
  - 自分の定義で、取り込み元があるとき：「取り込み元」として、相手の定義へのリンクと、「更新があります」（あれば）と、「更新を確かめる」（差分の画面へ）。
  - 自分の定義：「この定義から作られた写し」の一覧（`copies`。版番号、ポートの数、直した日）。それぞれに、「この写しの内容を取り込む」（差分の画面へ。相手はその写し）。無ければ、節ごと出さない。
- 一覧の「更新があります」の印を、差分の画面（`/definitions/:id/merge?other=<取り込み元の id>`）へのリンクにする。
- `/definitions/:id/merge?other=<相手の id>`（差分）:
  - 上に、自分の定義と相手の定義の名前。
  - 差分が空のとき：「違いは、ありません」。取り込み元で、更新の印が付いているときは、「確認済みにする」のボタン（何も選ばない取り込みを送り、印を消す）。
  - `matched` が 0 で、両方にポートがあるとき：「ポートの対応が取れません。別の製品の定義かもしれません。ポートは、すべて『相手にだけあるポート』と『自分にだけあるポート』として出ます」と出す。
  - 4 つの節：「項目の違い」（欄の名前、自分の値、相手の値）、「相手にだけあるポート」（足す）、「違いのあるポート」（自分と相手の 4 つの属性。違うところを強調）、「自分にだけあるポート」（消す）。行ごとにチェックボックス。**最初は、何も選ばれていない。**「すべて選ぶ」「すべて外す」。空の節は出さない。
  - 「自分にだけあるポート」には、「選ぶと、自分の定義から消えます」と書く。`in_use` のものは、チェックボックスを無効にし、「結線で使っています」と出す。
  - 「選んだものを取り込む」のボタン。待つ間は無効。終わったら、自分の定義の表示へ移る。
  - 409 `OTHER_CHANGED` と `VERSION_CONFLICT`：`messageFor` の文と、「差分を読み込み直す」。読み込み直すと、選択は外れる。
  - `other` が無い、数字でない：「相手の定義が、指定されていません」と、一覧へのリンク。

- [ ] **Step 1: 失敗するテストを書く**

- `merge.test.ts`: `toggle` で入り、もう 1 回で外れる。`selectAll` が、`in_use` のポートを除いてすべて選ぶ。`toMergeBody` が、`version`、`other_id`、`other_version` と、選んだキーの 4 つのリストを作る。`fieldLabel` が、`DefinitionInput::FIELDS` の 11 個すべてに、空でない日本語を返す。
- `CatalogPage.test.tsx`: `/catalog?q=dock&kind=device&page=2` で開く → API が、その 3 つで呼ばれ、入力に `dock` が入っている。語を入れて「探す」→ URL の `q` が変わり、`page` が 1 に戻る。`has_more` が false → 「次へ」が無効。0 件 → 空のときの文。`mine` と `my_copy_ids` の印。
- `DefinitionPage.test.tsx` に足す: ほかの人の定義で「取り込む」→ `copyDefinition` が呼ばれ、新しい定義へ移る。`my_copy_ids` があるとき、「取り込み済みです」と 3 つの選択肢。自分の定義で `source.has_update` → 「更新があります」と、差分へのリンク（`other` が取り込み元の id）。`copies` が 2 件 → 2 行。0 件 → 節が無い。
- `MergePage.test.tsx`: 差分（項目 2、足す 1、変える 1、消す 1）→ 5 行、どれも選ばれていない。名前と、足すポートを選んで送る → `mergeDefinition` が、その 2 つだけで呼ばれる。`matched` 0 → 対応が取れない旨の文。差分が空で `is_source` かつ更新あり → 「確認済みにする」。`in_use` → 無効。409 `OTHER_CHANGED` → 文と「差分を読み込み直す」。`other` なし → 指定されていない旨の文。

Run: `pnpm --dir web exec vitest run`
Expected: FAIL

- [ ] **Step 2: 実装する**

- [ ] **Step 3: 通ることを確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint && pnpm --dir web build`
Expected: すべて通る

- [ ] **Step 4: 開発用のサーバで、目で確かめる**

Task 6 と同じやり方で、利用者を 2 人使い、探す、取り込む、相手が直す、差分の画面、取り込んだ後、を、幅 1280 と 390 で画像に撮って読む。差分の画面で、自分の値と相手の値の区別がつくこと、幅 390 で横にはみ出さないこと。見えたものを報告に書く。作った利用者は、消す。

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(web): 定義を探す、取り込む、更新を選んで取り込む"
```

---

### Task 8: 通しの確認（Playwright）

**Files:**
- Modify: `e2e/tests/fixtures.ts`, `e2e/tests/login.spec.ts`（画面の変更に合わせる）
- Create: `e2e/tests/definitions.spec.ts`, `e2e/tests/import.spec.ts`

**Interfaces:**
- Consumes: 手元の `dist` サービス（代替のログインがある）。Task 5〜7 の画面。Task 3、4 の API。
- Produces: `fixtures.ts` に、2 人目の利用者 `other`（`{ page: Page, account: Account, signIn(): Promise<number> }`。別のブラウザの文脈。アドレスは `e2e-<行>-<幅>-b@example.com`。終わったら、1 人目と同じやり方で消す）と、`createDefinition(page, over?): Promise<{ id: number }>`（API で登録する補助）。

**決まり:**
- テストは、PC（1280×800）とスマホ（390×844）の 2 つの幅で実行される。
- 利用者は、テストごとに別のアドレス。終わったら（失敗しても）退会で消す。定義は、利用者と一緒に消える。
- 画面の要素は、役割と名前で探す（`getByRole`、`getByLabel`）。

**テスト:**

`definitions.spec.ts`:
- `登録して、一覧に出る`: 一覧（空の文）→「新しく登録する」→ 種類を機器、製品名 `通し ドック`、ポートを 2 個（`HDMI 1`／HDMI／メス、`LAN`／LAN（RJ45）／メス）→ 保存 → 表示のページに、名前とポート 2 行 → 一覧に 1 行。再読み込みしても出る。
- `直すと、内容が変わる`: API で登録 → 「変更する」→ 製品名を変え、ポートを 1 個消す → 保存 → 新しい名前、ポート 1 行。
- `入力の誤りが、欄に出る`: 製品名を空で保存 → 「製品名を入れてください」。購入のリンクに `javascript:alert(1)` を入れて保存 → リンクの欄の下に文。一覧は空のまま。
- `消す`: API で登録 → 「削除する」→ 確認 → 一覧に無い。
- `深いパスを直接開ける`: API で登録 → `/definitions/<id>` を直接開く → 名前が見える。未ログインで同じパスを開く → ログインの画面。パスは変わらない。

`import.spec.ts`:
- `探して、取り込む`: 2 人目が登録（製品名は、テストごとに違う語を含める）→ 1 人目が「探す」でその語を入れる → 1 件 → 開く → 「取り込む」→ 自分の定義として出る（「変更する」がある）→ 一覧に 1 行。
- `持ち主が出ない`: 探す画面と、2 人目の定義の表示で、ページの文字に、2 人目のメールアドレスと名前が無い。その 2 つの画面が呼んだ API の応答（`page.on('response')` で集める）にも無い。
- `更新を選んで取り込む`: 1 人目が取り込む → 1 人目が、写しのメモを `自分のメモ` にする → 2 人目が、API で、製品名を変え、ポートを 1 個足す → 1 人目の一覧に「更新があります」→ 押す → 差分に、製品名、メモ、足すポート → 製品名と、足すポートだけを選ぶ → 「選んだものを取り込む」→ 表示のページで、名前が新しく、ポートが増え、メモは `自分のメモ` のまま → 一覧の「更新があります」が消えている。
- `元が消えても、写しは残る`: 1 人目が取り込む → 2 人目が、API で定義を消す → 1 人目の一覧に写しがあり、表示のページに「取り込み元」の節が無い。
- `取り込み済みの定義`: 取り込んだ後、もう 1 回 2 人目の定義を開く → 「取り込み済みです」と、写しへのリンク。

- [ ] **Step 1: テストを書き、空振りしないことを確かめる**

それぞれのファイルで、期待の 1 つ（名前、件数）を、わざと違う値にして 1 回実行し、失敗することを確かめる。その出力を報告に残す。直して、通す。

Run: `scripts/build-dist.sh && docker compose --env-file .env.dev --profile dist up -d --build --wait dist && docker compose --env-file .env.dev --profile dist --profile e2e run --rm --user "$(id -u):$(id -g)" e2e`
Expected: すべて通る（これまでの 6 件と、新しい 10 件。2 つの幅で、合わせて 32 件）

- [ ] **Step 2: 全体を通す。後に残るものを確かめる**

Run: `scripts/test.sh`
Expected: exit 0。「e2e のテスト用の利用者が残っています」が出ない。かかった時間を報告に書く（e2e の段が 3 分を超えるなら、`workers` を見直す）。

Run: `git status --short && find . -path '*/node_modules' -prune -o ! -user "$(id -un)" -print | head`
Expected: どちらも空

Run（コミットの後）: `scripts/rehearse-deploy.sh`
Expected: exit 0。migrate が `0004` と `0005` を適用する。

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "test(e2e): 定義の登録と、取り込みの通しの確認"
```

---

### Task 9: 確認用の環境と本番へ出し、記録を書く

この Task は、利用者と一緒に進める。利用者の操作と承認が要る箇所を **【利用者】** と書く。エージェントは、`.env.*` と `.private-names` の中身を表示しない。

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（9.3 節に、実測の結果を足す）
- Create: `docs/journal/04-definitions.md`
- Create（Git の管理外）: `articles/04-definitions.md`

- [ ] **Step 1: 【利用者の承認】ブランチを push し、CI が通ることを確かめる**

push の前に、`.private-names` と、`.env.*` の値（URL、ホスト名、アカウント名、フォルダ名、アドレス）が、ファイルにも、ブランチの履歴にも、コミットの文にも無いことを確かめる（件数だけを出す）。

- [ ] **Step 2: 【利用者の承認】確認用の環境へデプロイする**

Run: `scripts/deploy.sh staging --yes`
Expected: migrate が `0004` と `0005` を適用。smoke がすべて OK（PUT がアプリまで届く、定義の本文が WAF を通る、を含む）。送ったファイルの数と、かかった時間を控える。

失敗したときの見方：
- migrate が失敗 → 応答の誤りの文を読む。`CHARACTER SET ascii COLLATE ascii_bin` や `DECIMAL` が原因でないかを見る。テーブルが半分できた状態なら、【利用者】に伝え、phpMyAdmin での後始末を相談する（勝手に消さない）。
- 定義の本文が 403 → WAF が止めている。どの本文かを切り分け、【利用者】に、管理画面のログで規則の名前を見てもらう。除外の規則は、相談なしに足さない。

- [ ] **Step 3: 【利用者】ブラウザで、確かめる**

確かめてもらうこと：
1. 定義を 1 つ登録する（日本語の名前、リンク、メモ、ポート数個）。一覧と表示に出る。
2. 直す。消す。
3. 探す画面で、語を入れて見つかる。
4. 別の Google アカウント（`ALLOWED_EMAILS` に足す）で、取り込み、相手が直す、更新を選んで取り込む。2 つ目のアカウントが無ければ、この項目は省き、省いたことを記録に書く。
5. スマホのブラウザで、登録と、差分の画面。
6. メモに `select * from users` と書いて保存する → 画面に、防御のしくみが止めた旨の文が出る（WAF の 403 の伝え方の確認）。

- [ ] **Step 4: 実測の結果を、設計書の 9.3 節に書く**

書くこと：PUT と DELETE が通ること。定義の本文と WAF（通ったもの、止められたもの）。テーブルを足した migrate の結果。送ったファイルの数と時間。画面の JavaScript の大きさ。検索の応答の時間（`curl -w '%{time_total}'` を数回。定義が少ないうちの値であることを書く）。

- [ ] **Step 5: 記録と、記事の下書きを書く**

`docs/journal/04-definitions.md`: 決めたことと理由（写しと版番号、ポートキー、差分をサーバで計算する、版番号での排他、画面のライブラリ）、詰まった点と解決、実測した事実、ライトにない機能を使っていないことの確認、後に回したこと。実名を書かない。
`articles/04-definitions.md`: 「みんなで直すカタログ」ではなく「各自のものを写す」にした理由。写しと元を、あとから突き合わせるためのポートキー。過去の版を持たずに、差分を出すやり方。SSH なしでテーブルを足す流れ（番号付きの SQL と、デプロイの中の適用）。WAF と、利用者が自由に書く欄。利用者が書き足すところは【 】で示す。

- [ ] **Step 6: Commit**

```bash
git add docs && git commit -m "docs: 区切り 4 の記録と、定義の実測"
```

- [ ] **Step 7: 【利用者の承認】main にマージする**

実行のときに変えたこと（利用者の決定、2026-12-23）: 本番へのデプロイは、この区切りでは行わない。最後の区切りで、まとめて行う。下の Run と Expected は、そのときのもの。

Run（利用者が端末で）: `scripts/deploy.sh production`
Expected: 最後の文まで進む。その後、【利用者】が本番で、定義を 1 つ登録して確かめる。

---

## この計画の後

- **区切り 5（結線図）**：実物（`items`）と結線（`connections`）。`definition_ports` の行を、結線が指す。そのときに入れるもの：結線で使っているポートを消せない（PUT は 409 `PORT_IN_USE`、差分の `in_use` を本物にする）、実物がある定義を消せない（409 `DEFINITION_IN_USE`）。
- **区切り 7（PWA）**：TanStack Query の結果を端末に保存して、通信がないときに見せる。
- **区切り 8（運用）**：報告と、管理者が定義を隠す操作（`hidden_at` を入れる画面）。停止された利用者の定義を、検索から外すか。回数制限（いまは、1 人 500 個の上限だけ）。検索が遅くなったときの索引（全文検索）。
- 区切り 3 から持ち越して、この計画でも扱わないもの：アップロードの大きさの検出（アップロードを入れる区切り）、action の固定（CI を次に大きく触るとき）、`deploy.sh` の文字の検査（`deploy.sh` を次に触るとき）、区切り 8 の項目。
