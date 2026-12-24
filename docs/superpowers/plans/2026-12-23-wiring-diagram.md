# 実物と結線図（区切り 5）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 場所を作り、自分の定義から実物を置き、ポートとポートを線でつなぐ結線図を、ブラウザで編集して保存できるようにする。結線で使っているポートと、実物がある定義は、消せないようにする。

**Architecture:** `places`、`items`、`connections` の 3 つのテーブルを足す。結線は「実物のポート」と「実物のポート」の組で、ケーブルも実物の 1 つ（両端がつながった 2 ポートのケーブルを、図では 1 本の線に描く）。場所 1 つぶんの内容は、1 回の GET でまとめて返す。図は React Flow（`@xyflow/react` 13）で描き、図のページだけ後から読み込む。形とオス・メスの合わない結線の判定は、サーバの 1 つのクラスで行い、結線の応答に警告として載せる。

**Tech Stack:** PHP 8.3〜8.5（素の PHP。実行時のライブラリは増やさない）、MySQL 8.4、React 19 + TypeScript + Vite、React Router、TanStack Query、zod（`zod/mini`）、`@xyflow/react` 13、Vitest + Testing Library（jsdom）、PHPUnit 12、Playwright（Docker の中）。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`（5.1 言葉、5.3 ポート、5.2 の「区切り 4 で入れないもの」、5.4 ケーブルとアダプタ、5.5 結線の規則、5.6 結線図、6.6 データ、9.1 React Flow、9.3 実測）

## 設計書からの変更と、私の判断

実装の前に、Task 1 の最初の手順で、設計書をこのとおりに直す（5.2、5.3、5.4、5.5、5.6、6.6。「私の判断」と書き添える）。

- **この区切りで作るテーブルは `places`、`items`、`connections` の 3 つ。** 部屋、家具、実物の配置図での位置と高さは区切り 6。公開リンクの合言葉は区切り 7。列は、要る区切りで足す。
- **`items` に持ち主の列を持たない。** 持ち主は、場所の持ち主で決まる（2 か所に持つと、食い違いうる）。設計書 6.6 の表を直す。
- **結線は 1 つのテーブルに、両端（実物とポート）を持つ。** 「1 つのポートに結線は 1 つ」は、場所の行をロックしたうえで、両方の端の列を調べて守る。それぞれの端の列には、UNIQUE も付ける。
- **ケーブルも実物。** 機器 A とケーブル、ケーブルと機器 B の 2 つの結線で表す。図では、ポートがちょうど 2 個で、両方がつながっているケーブルを 1 本の線に描く。それ以外（片方だけ、ポートが 3 個以上）は箱に描く。
- **ケーブルをはさまない結線もできる。** アダプタを直接さす、USB メモリをさす、などのため。線を引いたときに、「直接つなぐ」か「ケーブルをはさむ」かを選ぶ。
- **ケーブルを「その場で新しく登録する」は、自分のケーブルの定義から選んで、実物を作ることまで。** 定義そのものを新しく作るときは、定義の登録の画面へのリンクを出す（図の中に、定義のフォームを入れない）。
- **はさめるケーブルは、ポートがちょうど 2 個のものだけ。** どちらの端をどちらにさすかは、サーバが、形とオス・メスの合うほうに決める。
- **形とオス・メスの判定は、サーバの 1 か所で行う。** 形が同じで、オスとメスの組み合わせなら「合う」。合わないときは、結線の応答に警告（`shape` か `gender`）を載せる。つなぐことは止めない。画面は、つないだ後に、線の色と文で伝える（つなぐ前の確認は出さない。判定を 2 か所に持たないため）。
- **ポートに「向き」を足す**（利用者の決定、2026-12-23）。値は、指定なし（`none`）、入力（`in`）、出力（`out`）。HDMI や DisplayPort のように、オスとメスが入力と出力に対応しない端子のため。USB-C、LAN、ケーブルの端子のように、向きが決まらないものは「指定なし」。すでにあるポートは「指定なし」になる。向きは、定義の内容の一部（変えると版番号が増え、差分に「違いのあるポート」として出る）。
- **図では、入力の端子を箱の左、出力の端子を箱の右に出す。** 指定なしは左（私の判断。見にくければ、記録に書いて、後で見直す）。
- **出力と出力、入力と入力をつないだ線には、警告を出す。** 比べるのは、図の 1 本の線の両端（直接の結線の両端か、2 ポートのケーブルをはさんだ両端）。どちらかが「指定なし」なら、出さない。アダプタやハブをはさんだ先までは、追わない。この判定は、線をまとめる画面の 1 か所（`model.ts`）で行う（サーバの結線は、ケーブルの端子までしか知らないため）。形とオス・メスの判定は、サーバのまま。
- **同じ実物の 2 つのポートを直接つなぐことはできない**（422）。ケーブルをはさめば、できる（スイッチの 2 つのポートをつなぐ、など）。
- **実物の名前は任意。** 空なら、定義の名前（メーカー、型番、製品名）を出す。
- **図での位置は、整数の組（x、y）。** 単位は、図の座標（拡大していないときの px）。移動は、場所ごとの 1 回の PUT でまとめて保存する（リクエストの数を減らす）。位置の保存に、版番号は使わない（後から保存したほうが残る）。
- **実物を別の場所へ移す操作は、作らない。** 消して、置き直す。
- **上限**：1 人の場所は 20 個まで。1 つの場所の実物は 300 個まで。回数制限（区切り 8）ができるまでの歯止め。
- **ほかの人の場所、実物、結線は、あることも教えない**（404）。定義と違い、場所は公開しない（公開リンクは区切り 7）。
- **消せないものは、アプリの検査で守る。外部キーは CASCADE のまま。** 外部キーを RESTRICT にすると、退会（利用者の行を消して、連鎖で全部を消す）が止まる。結線で使っているポートを消す保存と取り込みは 409 `PORT_IN_USE`、実物がある定義の削除は 409 `DEFINITION_IN_USE`。
- **ポートの並びだけを変えた保存では、版番号を増やさない**（区切り 4 からの宿題）。並びは保存する。差分は並びを見ないので、写しの側に、中身のない「更新があります」が出なくなる。設計書 5.2 の該当の行を直す。
- **図のライブラリの表示（「React Flow」）は、残す**（設計書 9.1）。
- **この区切りでは入れないもの**
  - 配置図、部屋、家具、ケーブルの長さの目安（区切り 6）。実物ごとのケーブルの長さの上書きは、この区切りで入れる（線のラベルに出すため）。
  - 公開リンク、通信がないときの表示（区切り 7）。
  - 区切り 4 から持ち越した小さな指摘のうち、取り込みで「ケーブルの長さ」だけを選んだときに何も変わらない件、編集の途中でログインが切れると入力が消える件、送り直した直後のフォーカスの件。どれも、起きにくく、害が小さい。区切り 8 で見直す。
- **本番へのデプロイは、行わない**（最後の区切りでまとめて行う。利用者の決定）。

## Global Constraints

> **読み替え（実行中に決めた）**：本文の「→ 204」（場所・実物・結線の DELETE、位置の PUT、それぞれのテストの期待）は、すべて **200 `{"ok":true}`** と読み替える。既存の `DELETE /definitions/{id}` と同じ形で、実装もテストもそうなっている。本文は、実行の記録として書き換えない。

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron を使わない（この計画では 0 個）。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。PHP の設定を `.htaccess` や php.ini に書かない。サーバの `serialize_precision` は 17（JSON は `Response` が作る。`json_encode` を直接、応答に使わない）。
- 1 回のリクエストは、30 秒と 128M に収まる（CGI 版の初期値）。
- Composer で入れる実行時のライブラリは `firebase/php-jwt` の 1 個だけ。増やさない。開発用は PHPUnit だけ。
- API の認証に `Authorization` ヘッダを使わない。ログインは Cookie（`AuthController::requireUser`）。
- テーブルの変更は、`api/migrations/` の番号付きの SQL。1 ファイルに 1 文。名前は `^\d{4}_[a-z0-9_]+\.sql$`。型と文字コードの書き方は、`0004`、`0005` に合わせる。この計画の番号は、`0006`（ポートの向き）、`0007`〜`0009`（場所、実物、結線）。
- SQL は、すべてプレースホルダ。時刻は、注入した時計（UTC）から `Y-m-d H:i:s` で渡す。`NOW()` を使わない。
- 応答の誤りの形は `{"error":{"code":"…","message":"…"}}`。入力の誤りは 422 `VALIDATION` で、`error.fields`（欄の名前 → 日本語の文）を足す。
- **ほかの人の場所、実物、結線は、読むことも書くこともできない。あることも教えない（404 `NOT_FOUND`）。**
- ほかの人の定義についての応答に、持ち主を示すものを入れない（区切り 4 と同じ）。
- 場所や実物の名前、定義の内容、メールアドレスを、ログに書かない。
- WAF を無効にしない。除外の規則を足さない。
- 秘密の値、実際のドメイン名、ホスト名、アカウント名、メールアドレス、Google のクライアント ID を、リポジトリのファイルに書かない。例には `connections.example.com` と `user@example.com` を使う。
- エージェントは、`.env.staging`、`.env.production`、`.private-names` の中身を表示しない、会話に書かない。
- 本番へのデプロイは、この計画では行わない。
- Docker の中で作るファイルの持ち主を root にしない（`--user "$(id -u):$(id -g)"`）。
- **`@xyflow/react` は 13 系を入れ、入れた版の公式の文書（https://reactflow.dev/ と、v13 への移行の手引き）を読んでから使う。** v12 以前の書き方を、記憶で書かない。この計画は、ライブラリの関数の名前を決めていない。
- 図のページ（React Flow を含む）は、後から読み込む（`React.lazy`）。最初に読み込む JavaScript を、いまの大きさ（gzip 後 110.7 kB）から大きく増やさない。
- 見た目は、素の CSS。配色は、既存の変数を使い、明るい配色と暗い配色の両方で確かめる。幅 390px で、横にはみ出さない。
- 保存（mutation）は、自動で送り直さない（区切り 4 と同じ）。
- 文書、コメント、コミットの文は日本語。コミットは `feat/wiring` ブランチに行う。main へのマージと push は、利用者の指示を受けてから。
- `articles/` は Git の管理外。

## Review Focus

1. **ほかの人のものに届く道**：ほかの人の場所の内容の取得、実物の追加、位置の保存、結線。自分の場所に、ほかの人の定義や、ほかの場所の実物を混ぜる。実物の定義に無いポートを指す。どれも 404 か 422 で、何も書き換えない。→ Task 4、Task 5、Task 6
2. **1 つのポートに 2 つの結線**：片方の端の列と、もう片方の端の列にまたがる重なり。同時の 2 つのリクエスト。ケーブルをはさむ結線の途中の失敗（実物だけができて、結線ができない）。→ Task 6
3. **使っているものが消える道**：ポートを消す保存、取り込みでのポートの削除、定義の削除。どの道からも 409 で、何も書き換えない。退会は、これまでどおり全部を消せる（ほかの人の写しは残る）。→ Task 7
4. **変な入力**：位置に小数や文字や大きすぎる数、位置の保存に、ほかの場所の実物の id、301 個目の実物、ポートが 3 個のケーブルをはさむ、両端に同じポート、名前に制御文字。どれも 422 か、正しく扱う。500 にならない。→ Task 4、Task 5、Task 6
5. **図と、サーバの内容のずれ**：保存の失敗（図が、保存されていない状態のまま残らない）。別のタブで実物が消された後の操作（404 を伝えて、取り直す）。定義を直した後（ポートの名前、増えたポート）に、図を開き直すと反映される。→ Task 9、Task 10、Task 11

---

### Task 1: 設計書の直しと、サーバの持ち越し

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（上の「設計書からの変更」のとおり）、`CLAUDE.md`（計画の一覧にこの計画を足す。ブランチの例を `feat/wiring` に）
- Modify: `api/src/Definitions/Definitions.php`, `api/src/Definitions/DefinitionController.php`, `api/src/Definitions/ImportController.php`, `api/src/Definitions/DefinitionDiff.php`, `api/src/Kernel.php`
- Create: `api/src/Http/Ids.php`, `api/src/Definitions/DefinitionShape.php`
- Test: `api/tests/Http/IdsTest.php`, `api/tests/Definitions/DefinitionEndpointTest.php`, `api/tests/Definitions/ImportEndpointTest.php`, `api/tests/Definitions/CatalogEndpointTest.php`

**Interfaces:**
- Produces:
  - `App\Http\Ids::positive(mixed $raw): ?int`（1 以上の整数か、その形の文字列なら int。それ以外は null。`"01"`、`"1.0"`、`" 1"`、負の数、0、PHP_INT_MAX を超える数字の並びは null）
  - `App\Http\Ids::path(string $raw): int`（null のとき `HttpError(404, 'NOT_FOUND', …)`）
  - `App\Definitions\DefinitionShape::SIZES`、`DefinitionShape::PORT_ATTRS`（`Definitions` と `DefinitionDiff` の同じ定数を、ここに移す）
  - `Kernel` の中の、コントローラを作るクロージャ（`$definitions`、`$imports`）を、1 つの補助にまとめる。後の Task が、同じ形でコントローラを足す。
- 動きの変更:
  - `Definitions::replace()`：内容の比べ方から、ポートの並びを外す。並びだけが違う保存は、並びを保存し、`updated_at` を変えず、版番号を増やさない。
  - `ImportController::copy`：元の定義の内容を、`Definitions::create()` のトランザクションの中（元の行をロックした後）で読む。写しの内容と、覚える版番号が、同じ時点のものになる。`create()` の引数の形を変えてよい（例：`createCopy(int $ownerId, int $sourceId): int` を足す）。

- [ ] **Step 1: 設計書と CLAUDE.md を直す**
- [ ] **Step 2: 失敗するテストを書く**
  - `IdsTest`：上の Produces の例を、1 つずつ。
  - `testReorderOnlyKeepsVersion`：ポート 2 個の定義を作り、並びを入れ替えて PUT → 200、`version` は 1 のまま、応答のポートの並びは入れ替わっている。続けて、名前を変えて PUT（`version: 1`）→ 200、`version` は 2。
  - `testCopyReadsSourceInsideTransaction`：`createCopy` が返した写しの `source_version` と内容が、その時点の元と一致する（元を直した後に写す → 新しい内容と新しい版番号）。
  - `testCatalogFindsEmoji`：名前に絵文字を含む定義が、その絵文字の語で見つかる。
- [ ] **Step 3: 実装する**（id の検査を `Ids` に寄せる。`DefinitionController::id` と `ImportController::positiveIdText` を消す）
- [ ] **Step 4: 確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る（区切り 4 の終わりは 348 件）。

- [ ] **Step 5: Commit**（`docs(spec): 区切り 5 の決定` と `refactor(api): id の検査と定数を 1 か所に。並びだけの保存で版番号を増やさない`）

---

### Task 2: 画面の持ち越し

**Files:**
- Modify: `web/src/definitions/MergePage.tsx`, `web/src/definitions/DefinitionForm.tsx`, `web/src/definitions/DefinitionPage.tsx`, `web/src/app/useMe.ts`（または `['me']` を書き換えている箇所）, `e2e/tests/import.spec.ts`
- Create: `web/src/definitions/MergeSections.tsx`, `web/src/app/useBusy.ts`
- Test: `web/src/definitions/MergePage.test.tsx`, `web/src/definitions/DefinitionPage.test.tsx`, `web/src/definitions/DefinitionForm.test.tsx`, `web/src/app/useBusy.test.tsx`, `web/src/app/App.test.tsx`

**Interfaces:**
- Produces:
  - `useBusy(): { busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }`。`run` は、前の `fn` が終わるまで、次の呼び出しを何もせずに返す（描き直しを待たずに効く。ref で持つ）。`busy` は、ボタンの無効化に使う。後の Task の保存のボタンも、これを使う。
  - `MergeSections.tsx`：`MergePage.tsx` から、差分の節の部品（項目の違い、ポートの 3 つの節）を移す。`MergePage.tsx` は 200 行以下にする。

- [ ] **Step 1: 失敗するテストを書く**
  - `useBusy`：同じ瞬間に `run` を 2 回呼ぶ → `fn` は 1 回だけ呼ばれる。終わった後は、もう一度呼べる。`fn` が失敗しても、`busy` は false に戻る。
  - `DefinitionForm`、`DefinitionPage`（「取り込む」）、`MergePage`（「選んだものを取り込む」）：`fireEvent.click` を続けて 2 回 → 送るのは 1 回。
  - `MergePage`：「差分を読み込み直す」を押してから新しい差分が届くまで、チェックボックス、「すべて選ぶ」、「選んだものを取り込む」が無効。届いた後は、何も選ばれていない。
  - `MergePage`：差分の問い合わせが 404 で、自分の定義は読めている → 「相手の定義が見つかりません。消されたか、見られなくなりました」と、自分の定義へのリンク。
  - `App`：利用者 A でログインした状態から、`['me']` が利用者 B に変わる → `['definitions']` で始まる問い合わせが、すべて古い扱いになる。
- [ ] **Step 2: 実装する**（3 か所の「二重の送信を防ぐ」コメントを、実際の動きに合わせて直す）
- [ ] **Step 3: e2e の探し方を直す**：`import.spec.ts` の `getByRole('listitem')` を、検索の結果の一覧に絞る（一覧に名前を付ける。例：`aria-label="検索の結果"`）。持ち主が出ないことの確認に、`title` と `aria-label` の属性の値も含める。
- [ ] **Step 4: 確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint && scripts/test.sh`
Expected: すべて通る。e2e は 32 件。

- [ ] **Step 5: Commit**（`fix(web): 二重の送信を ref で防ぐ。差分の読み込み直しの間は操作を止める`）

---

### Task 3: ポートの向き

**Files:**
- Create: `api/migrations/0006_add_direction_to_definition_ports.sql`
- Modify: `api/src/Definitions/DefinitionInput.php`, `api/src/Definitions/DefinitionShape.php`, `api/src/Definitions/Definitions.php`, `api/src/Definitions/DefinitionController.php`, `api/src/Definitions/DefinitionDiff.php`
- Modify: `web/src/definitions/types.ts`, `web/src/definitions/form.ts`, `web/src/definitions/PortsEditor.tsx`, `web/src/definitions/DefinitionPage.tsx`, `web/src/definitions/MergeSections.tsx`, `web/src/definitions/format.ts`, `web/src/test/definitions.ts`, `e2e/tests/fixtures.ts`
- Test: `api/tests/Definitions/DefinitionInputTest.php`, `api/tests/Definitions/DefinitionEndpointTest.php`, `api/tests/Definitions/DefinitionDiffTest.php`, `api/tests/Definitions/ImportEndpointTest.php`, `api/tests/Definitions/DefinitionTablesTest.php`, `web/src/definitions/*.test.*`

**Interfaces:**
- Produces:
  - `definition_ports.direction` VARCHAR(8)（`0005` の `gender` と同じ書き方）NOT NULL DEFAULT `'none'`。すでにある行は `'none'`。
  - `DefinitionInput::DIRECTIONS = ['none', 'in', 'out']`。入力のポートの `direction` は、無ければ `'none'`。null、配列、ほかの文字列は 422（欄は、ポートのほかの属性と同じ決まりのキー）。
  - `DefinitionShape::PORT_ATTRS` に `direction` を足す。版番号の比べ方、差分（`changed`）、取り込み（`update_ports`、`add_ports`）、写しが、向きを含む。
  - 応答の `Port` に `direction` を足す。
  - 画面
    - フォームのポートの行に、「向き」の選択（指定なし／入力／出力。初めは、指定なし）。説明の文：「映像や音声のように、流れる向きが決まっている端子で選びます。USB や LAN は、指定なしのままで構いません」。
    - 表示のページと、差分のページのポートに、向きを出す（指定なしは「—」）。差分では、違っていれば、ほかの属性と同じ印。
    - `format.ts`：`directionLabel('in') === '入力'`、`'out'` → `'出力'`、`'none'` → `'指定なし'`。
    - スキーマ：`direction` は必須（サーバは、いつも返す）。知らない値は、失敗。

- [ ] **Step 1: 失敗するテストを書く**
  - `DefinitionTablesTest`：列がある。初期値が `none`。
  - `DefinitionInputTest`：`direction` なし → `none`。`in`、`out` は通る。`IN`、`both`、null、配列は、誤りになり、ほかの誤りと一緒に集まる。
  - `DefinitionEndpointTest`：`out` で作る → 応答と、読み直した結果に `out`。向きだけを変えて PUT → 版番号が 2。
  - `DefinitionDiffTest`、`ImportEndpointTest`：向きだけが違うポートが `changed` に出る。`update_ports` で取り込むと、向きが写る。写しに、向きが写る。
  - 画面：フォームで向きを選んで送る → 本文の `direction`。変更のページで、読み込んだ向きが選ばれている。表示と差分に出る。幅 390 で、ポートの行がはみ出さない（画像で確かめる）。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 確かめる**

Run: `scripts/test.sh`
Expected: exit 0（e2e 32 件。`fixtures.ts` の見本のポートに、向きを 1 つ入れておく）。

- [ ] **Step 4: Commit**（`feat: ポートに向き（入力、出力）を足す`）

---

### Task 4: テーブルと、場所の API

**Files:**
- Create: `api/migrations/0007_create_places.sql`, `api/migrations/0008_create_items.sql`, `api/migrations/0009_create_connections.sql`
- Create: `api/src/Places/Places.php`, `api/src/Places/PlaceController.php`, `api/src/Places/NameInput.php`
- Modify: `api/src/Kernel.php`
- Create: `api/tests/Places/PlaceCase.php`, `api/tests/Places/PlaceTablesTest.php`, `api/tests/Places/PlaceEndpointTest.php`, `api/tests/Places/NameInputTest.php`

**テーブル**（id と時刻の型は `0004` に合わせる）

| テーブル | 列 |
|---|---|
| `places` | `id`、`owner_id`（users、CASCADE）、`name` VARCHAR(60)、`created_at`、`updated_at`。INDEX(`owner_id`) |
| `items` | `id`、`place_id`（places、CASCADE）、`definition_id`（definitions、CASCADE）、`name` VARCHAR(100) NULL、`diagram_x` INT、`diagram_y` INT、`cable_length_cm` DECIMAL(5,1) NULL、`created_at`、`updated_at`。INDEX(`place_id`)、INDEX(`definition_id`) |
| `connections` | `id`、`place_id`（places、CASCADE）、`a_item_id`・`b_item_id`（items、CASCADE）、`a_port_id`・`b_port_id`（definition_ports、CASCADE）、`created_at`。UNIQUE(`a_item_id`,`a_port_id`)、UNIQUE(`b_item_id`,`b_port_id`)、INDEX(`place_id`) |

**Interfaces:**
- Produces:
  - `NameInput::parse(mixed $raw, int $max, bool $required): ?string`。前後の空白を除く。空は、`$required` なら誤り、そうでなければ null。`$max` 文字（`mb_strlen`）を超える、制御文字（C0、C1、改行を含む）がある、文字列でない → 誤り。誤りは `\InvalidArgumentException`（文は、欄に出す日本語）。
  - `Places::MAX_PER_OWNER = 20`
  - `Places::ownedBy(int $placeId, int $ownerId, bool $forUpdate = false): ?array`（自分の場所でなければ null。後の Task が、権限の確認とロックに使う）
  - API（すべて、ログインが要る。401 `UNAUTHENTICATED`）
    - `GET /places` → 200 `{"places":[Place…]}`（名前の順ではなく、作った順）
    - `POST /places` 本文 `{"name"}` → 201 `{"place": Place}`。21 個目は 409 `TOO_MANY`。名前の誤りは 422（`fields.name`）
    - `PUT /places/{id}` 本文 `{"name"}` → 200 `{"place": Place}`
    - `DELETE /places/{id}` → 204（実物と結線も消える）
    - `Place = {"id","name","item_count","updated_at"}`
    - ほかの人の場所、無い場所、id の形が違う → 404 `NOT_FOUND`
  - `Tests\Places\PlaceCase`（`ApiCase` を継ぐ）：`place(array $cookies, string $name = '自宅'): array`

- [ ] **Step 1: 失敗するテストを書く**
  - `PlaceTablesTest`：3 つのテーブルと、上の索引と外部キーがある。利用者を消すと、場所、実物、結線が消える。定義を消すと、その実物と、その実物の結線が消える。ポートの行を消すと、そのポートの結線が消える。
  - `NameInputTest`：60 文字は通り 61 文字は誤り（全角で数える）。空白だけ、改行、`\x7f`、`\u{85}`、配列、数値。絵文字は通る。
  - `PlaceEndpointTest`：作る → 一覧に出る（`item_count` は 0）。名前を変える。消す → 一覧から消え、`places` の行が 0。ログインなしは 401。ほかの人の場所への GET 以外の 2 つ（PUT、DELETE）は 404 で、行は変わらない。21 個目は 409 で、行は 20 のまま。名前が空は 422 で `fields.name` がある。
- [ ] **Step 2: 実装する**（上限は、利用者の行をロックしてから数える。`Definitions::create` と同じやり方）
- [ ] **Step 3: 確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る。PHP 8.4 と 8.5 でも（`scripts/test.sh` の中で実行される）。

- [ ] **Step 4: Commit**（`feat(api): 場所、実物、結線のテーブルと、場所の API`）

---

### Task 5: 実物と、場所の内容の API

**Files:**
- Create: `api/src/Places/Items.php`, `api/src/Places/ItemController.php`, `api/src/Places/ItemInput.php`, `api/src/Places/Graph.php`
- Modify: `api/src/Kernel.php`, `api/src/Definitions/Definitions.php`（`find()` のポートに、行の `id` を足す。定義の API の応答には出さない）
- Test: `api/tests/Places/ItemEndpointTest.php`, `api/tests/Places/GraphEndpointTest.php`, `api/tests/Places/ItemInputTest.php`

**Interfaces:**
- Consumes: `Places::ownedBy`、`NameInput::parse`、`Ids`、`Definitions::find`
- Produces:
  - `Items::MAX_PER_PLACE = 300`、`ItemInput::MAX_COORD = 100000`（位置は、−100000〜100000 の整数。JSON の整数だけを受ける。`1.5`、`"10"`、`1e3` は誤り）
  - `Items::inPlace(int $placeId): array`、`Items::find(int $itemId): ?array`（場所の id を含む）
  - API
    - `GET /places/{id}/graph` → 200 `Graph`
    - `POST /places/{id}/items` 本文 `{"definition_id","name","x","y","cable_length_cm"}`（`name` と `cable_length_cm` は null でよい）→ 201 `{"item": Item, "definition": GraphDefinition}`。自分の定義でない（ほかの人の、無い、隠された）は 422（`fields.definition_id`：「自分の定義を選んでください」。あるかどうかを教えない）。301 個目は 409 `TOO_MANY`
    - `PUT /items/{id}` 本文 `{"name","cable_length_cm"}` → 200 `{"item": Item}`
    - `DELETE /items/{id}` → 204（その実物の結線も消える）
    - `PUT /places/{id}/layout` 本文 `{"items":[{"id","x","y"}…]}` → 204。1 個でも、この場所の実物でない id、重なった id、誤った位置があれば 422 で、何も書き換えない。0 個は 422。301 個以上は 422
  - 応答の形
    - `Graph = {"place":{"id","name"}, "definitions":[GraphDefinition…], "items":[Item…], "connections":[Connection…]}`（`connections` は、この Task では空の配列。Task 6 が入れる）
    - `GraphDefinition = {"id","kind","maker","model","name","cable_length_cm","ports":[{"id","port_key","label","shape","gender","standard","direction"}…]}`（この場所の実物が指す定義だけ。重ならない。ポートは並びの順）
    - `Item = {"id","definition_id","name","x","y","cable_length_cm"}`
  - `cable_length_cm` の検査は、定義と同じ決まり（0.1〜9999.9、小数 1 桁）。`DefinitionInput` の検査を、関数として切り出して使う（写さない）。定義の種類がケーブルでない実物に長さが送られたら、null にして保存する。

- [ ] **Step 1: 失敗するテストを書く**
  - `ItemInputTest`：位置の境界（100000 は通る、100001 は誤り）、小数、文字列、null、欠けている。
  - `ItemEndpointTest`：実物を置く → graph に出る。同じ定義で 2 個置ける。名前と長さを変える。消す。ほかの人の場所へ置く → 404。ほかの人の定義で置く → 422（`fields.definition_id`）。隠された自分の定義では置ける。ほかの人の実物の PUT、DELETE → 404。301 個目 → 409、行は 300。機器の実物に長さを送る → 保存された値は null。
  - `GraphEndpointTest`：実物 3 個（定義は 2 種類）→ `definitions` は 2 件、ポートは並びの順で、行の `id` がある。ほかの人の場所 → 404。応答に `owner_id` が無い。定義のポートの名前を変えた後の graph に、新しい名前が出る。
  - layout：2 個の位置を保存 → graph に反映。ほかの場所の実物の id を混ぜる → 422、どれも変わらない。同じ id が 2 回 → 422。位置に `1.5` → 422。
- [ ] **Step 2: 実装する**（layout は、場所の行をロックして、1 つのトランザクションで）
- [ ] **Step 3: 確かめる**（Task 4 と同じ Run）
- [ ] **Step 4: Commit**（`feat(api): 実物の追加、変更、削除と、場所の内容の取得、位置の保存`）

---

### Task 6: 結線の API

**Files:**
- Create: `api/src/Places/PortMatch.php`, `api/src/Places/Connections.php`, `api/src/Places/ConnectionController.php`, `api/src/Places/PortTaken.php`
- Modify: `api/src/Kernel.php`, `api/src/Places/Graph.php`
- Test: `api/tests/Places/PortMatchTest.php`, `api/tests/Places/ConnectionEndpointTest.php`, `api/tests/Places/CableEndpointTest.php`

**Interfaces:**
- Consumes: `Places::ownedBy(…, forUpdate: true)`、`Items`、`Definitions::find`（ポートの行の id）
- Produces:
  - `PortMatch::warning(array $portA, array $portB): ?string`。形が違えば `'shape'`。形が同じで、オスとメスの組でなければ `'gender'`。合えば null。
  - `PortMatch::cableEnds(array $portA, array $portB, array $cablePorts): array{0:int,1:int}`。2 個のケーブルのポートのうち、A の側にさす行の id と、B の側にさす行の id。警告の数が少ない向きを選ぶ。同じなら、並びの順（1 個目を A に）。
  - `Connections::usedPortIds(int $definitionId): array`（その定義の実物の結線で使われている、ポートの行の id。Task 7 が使う）
  - API
    - `POST /places/{id}/connections` 本文 `{"a":{"item_id","port_id"},"b":{"item_id","port_id"},"via":null | {"item_id"} | {"definition_id","x","y"}}` → 201 `{"connections":[Connection…],"item": Item|null,"definition": GraphDefinition|null}`
      - `via` が null：結線を 1 つ作る。
      - `via.item_id`：この場所にある、ポートがちょうど 2 個で、どちらもつながっていないケーブルの実物をはさむ。結線を 2 つ作る。
      - `via.definition_id`：自分の、種類がケーブルで、ポートがちょうど 2 個の定義から、実物を作ってはさむ。`item` と `definition` に、作ったものを返す。
      - すべて、1 つのトランザクション。途中で失敗したら、実物も結線も残らない。
    - `DELETE /connections/{id}` → 204
    - `POST /items/{id}/swap` 本文 `{"item_id"}` か `{"definition_id"}` → 200 `{"connections":[Connection…],"item": Item|null,"definition": GraphDefinition|null}`。`{id}` はケーブルの実物（ポートがちょうど 2 個で、1 つ以上つながっている）。その結線を、替わりのケーブル（条件は `via` と同じ）のポートへ移す。並びが同じ番目のポートへ移す。新しく作る実物は、元の実物と同じ位置に置く。元のケーブルは、つながっていない実物として残る。
    - `Connection = {"id","a":{"item_id","port_id"},"b":{"item_id","port_id"},"warning": null|"shape"|"gender"}`
    - `GET /places/{id}/graph` の `connections` に、この場所の結線を入れる（`warning` つき）。
  - 誤り
    - 422 `VALIDATION`（`fields` の欄は `a`、`b`、`via` のどれか）：実物がこの場所に無い、ポートがその実物の定義のものでない、両端が同じポート、`via` なしで両端が同じ実物、`via` のケーブルが条件に合わない、形の違う本文。
    - 409 `PORT_TAKEN`：どちらかのポートに、すでに結線がある。何も書き換えない。
    - 404：ほかの人の場所、実物、結線。
  - 決まり：場所の行をロックしてから、両端のポートが、`a_*` の列にも `b_*` の列にも現れないことを確かめる。

- [ ] **Step 1: 失敗するテストを書く**
  - `PortMatchTest`：HDMI メスと HDMI オス → null。HDMI メスと HDMI メス → `gender`。HDMI と USB-C → `shape`（オスとメスが合っていても）。`cableEnds`：A が HDMI メス、B が DisplayPort メス、ケーブルが（DisplayPort オス、HDMI オス）→ 2 個目を A に。どちらの向きも同じ → 並びの順。
  - `ConnectionEndpointTest`：直接つなぐ → graph に出る、`warning` は null。合わない組 → 201 で `warning` が付く。同じポートにもう 1 つ（a の側として、b の側として、の両方）→ 409、`connections` の行は 1 のまま。両端が同じ → 422。同じ実物の 2 つのポートを直接 → 422。ほかの場所の実物 → 422。その実物の定義に無いポートの id → 422。ほかの人の場所 → 404。結線を消す → 204、行は 0。ほかの人の結線を消す → 404。実物を消す → その結線も消える。
  - `CableEndpointTest`：`via.definition_id` で機器 2 台をつなぐ → 実物が 1 個増え、結線が 2 つ、`item` が返る。`via.item_id` で、置いてあるケーブルをはさむ。ポートが 3 個のケーブル → 422（`fields.via`）、実物は増えない。すでに片方がつながっているケーブル → 422。ほかの人の定義 → 422。B の側のポートがふさがっている → 409、実物も結線も増えない（巻き戻る）。同じ実物の 2 つのポートを、ケーブルをはさんでつなぐ → 201。swap：つながっているケーブルを、別の定義のケーブルに替える → 両端の相手は同じ、元のケーブルは結線 0 で残る、新しい実物は同じ位置。片方だけつながっているケーブルの swap → 結線 1 つが移る。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 確かめる**（Task 4 と同じ Run）
- [ ] **Step 4: Commit**（`feat(api): 結線を作る、消す、ケーブルをはさむ、替える`）

---

### Task 7: 使っているポートと定義を守る

**Files:**
- Modify: `api/src/Definitions/Definitions.php`, `api/src/Definitions/DefinitionController.php`, `api/src/Definitions/ImportController.php`, `api/src/Definitions/DefinitionDiff.php`
- Create: `api/src/Definitions/PortInUse.php`
- Modify: `web/src/definitions/types.ts`, `web/src/definitions/DefinitionPage.tsx`, `web/src/definitions/DefinitionFormPage.tsx`, `web/src/definitions/MergeSections.tsx`, `web/src/api/session.ts`
- Modify: `scripts/smoke.sh`
- Test: `api/tests/Places/InUseTest.php`, `api/tests/Definitions/DefinitionDiffTest.php`, `web/src/definitions/DefinitionPage.test.tsx`, `web/src/definitions/DefinitionFormPage.test.tsx`, `web/src/definitions/MergePage.test.tsx`

**Interfaces:**
- Consumes: `Connections::usedPortIds`、`Items`
- Produces:
  - `Definitions::writeContent()`（PUT と取り込みの、両方が通る 1 か所）：消そうとするポートが結線で使われていたら `PortInUse` を投げ、何も書き換えない。→ 409 `PORT_IN_USE`（message に、そのポートの表示名を入れる）
  - `DELETE /definitions/{id}`：実物が 1 個でもあれば 409 `DEFINITION_IN_USE`。
  - `DefinitionDiff::between(array $mine, array $other, array $usedPortKeys = []): array`。`missing` の `in_use` が、本物になる。DB には触れないまま（使っているキーは、呼ぶ側が渡す）。
  - `Detail`（自分の定義だけ）に `item_count` を足す。ほかの人の定義では null。
  - 画面
    - 表示のページ：`item_count` が 1 以上なら、「消す」を出さず、「この定義の実物が N 個あります。実物を消すと、定義を消せます」と出す。
    - 変更のページ：409 `PORT_IN_USE` のとき、サーバの文（ポートの名前入り）と、「結線を外してから、消してください」を出す。入力は残す。
    - 差分のページ：`in_use` の行の「結線で使っています」を、チェックボックスに `aria-describedby` で結び付ける。
    - `messageFor`：`PORT_IN_USE`、`DEFINITION_IN_USE`、`PORT_TAKEN` の文を足す。

- [ ] **Step 1: 失敗するテストを書く**
  - `InUseTest`：結線で使っているポートを外した PUT → 409 `PORT_IN_USE`、定義もポートも版番号も変わらない。使っていないポートを外す PUT → 200。使っているポートの名前を変える PUT → 200（行の id は同じで、結線は残る）。取り込みの `remove_ports` に、使っているキー → 409、何も変わらない。差分の `in_use` が true。実物がある定義の DELETE → 409 `DEFINITION_IN_USE`、行は残る。実物を消した後は 204。`item_count` が、自分の定義で数になり、ほかの人から見ると null。**退会（`DELETE /me`）→ 利用者、場所、実物、結線、定義がすべて消える。ほかの人の写しは残る。**
  - `DefinitionDiffTest`：`between` に使っているキーを渡す → その `missing` だけ `in_use` が true。
  - 画面：上の 3 つの画面の決まりを、1 つずつ。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: smoke に足す**：ログインなしの `GET /api/places` が 401。
- [ ] **Step 4: 確かめる**

Run: `scripts/test.sh`
Expected: exit 0。

- [ ] **Step 5: Commit**（`feat: 結線で使っているポートと、実物がある定義を消せないようにする`）

---

### Task 8: 画面：場所の一覧

**Files:**
- Create: `web/src/places/types.ts`, `web/src/places/api.ts`, `web/src/places/PlacesPage.tsx`, `web/src/test/places.ts`
- Modify: `web/src/app/routes.tsx`, `web/src/app/Layout.tsx`, `web/src/index.css`
- Test: `web/src/places/PlacesPage.test.tsx`, `web/src/places/types.test.ts`

**Interfaces:**
- Consumes: Task 4〜6 の API、`useBusy`、`renderWithProviders`、`stubApi`
- Produces:
  - `types.ts`：`Place`、`Graph`、`GraphDefinition`、`GraphPort`、`Item`、`Connection`、`End` の zod のスキーマと型（Task 4〜6 の応答の形のとおり）
  - `api.ts`：`listPlaces`、`createPlace`、`renamePlace`、`deletePlace`、`getGraph`、`addItem`、`updateItem`、`deleteItem`、`saveLayout`、`connect`、`disconnect`、`swapCable`。問い合わせのキーは `['places']`、`['places', id, 'graph']`
  - 経路：`/places`（一覧）。ナビに「場所」を足す（「定義」の前）。`/` は `/places` へ送る（いまは `/definitions`。この経路を前提にしているテストと e2e を、合わせて直す）。
  - 画面の決まり
    - 一覧：名前（結線図へのリンク）と、実物の数。0 件のときは、「場所を作ると、機器を置いて、つなげます」と、作るフォーム。
    - 作る：名前の欄と「場所を作る」。422 は欄に出す。409 `TOO_MANY` は「場所は 20 個までです」。作ったら、その場所の結線図へ進む。
    - 名前を変える：その行で、欄に切り替える。
    - 消す：「この場所の実物 N 個と、その結線も消えます」と確かめてから。
  - `test/places.ts`：`placeOf`、`graphOf`、`itemOf`、`graphDefinitionOf`、`connectionOf`（テスト用の見本）

- [ ] **Step 1: 失敗するテストを書く**（上の画面の決まりを 1 行ずつ。スキーマは、サーバの見本の JSON が通ることと、`warning` が知らない値のとき失敗すること）
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint`
Expected: すべて通る。

- [ ] **Step 4: Commit**（`feat(web): 場所の一覧、作る、名前を変える、消す`）

---

### Task 9: 画面：結線図を描く、箱を動かす

**Files:**
- Modify: `web/package.json`（`@xyflow/react` の 13 系の最新）
- Create: `web/src/places/DiagramPage.tsx`, `web/src/places/diagram/model.ts`, `web/src/places/diagram/Diagram.tsx`, `web/src/places/diagram/ItemNode.tsx`, `web/src/places/diagram/CableEdge.tsx`, `web/src/places/diagram/labels.ts`
- Modify: `web/src/app/routes.tsx`（`/places/:id`。図は `React.lazy`）, `web/src/index.css`
- Test: `web/src/places/diagram/model.test.ts`, `web/src/places/diagram/labels.test.ts`, `web/src/places/DiagramPage.test.tsx`

**Interfaces:**
- Consumes: `getGraph`、`saveLayout`、`types.ts`
- Produces:
  - `model.ts`（React Flow に頼らない、純粋な関数）
    - `type Box = { itemId: number; title: string; kind: Kind; x: number; y: number; ports: BoxPort[] }`、`type BoxPort = { portId: number; label: string; shape: string; gender: string; direction: Direction; connectionId: number | null }`
    - `type Line = { key: string; from: End; to: End; cableItemId: number | null; connectionIds: number[]; label: string; warning: 'shape' | 'gender' | null; directionWarning: boolean }`
    - `toDiagram(graph: Graph): { boxes: Box[]; lines: Line[] }`。ポートがちょうど 2 個で両方がつながっているケーブルは、箱にせず、相手の 2 つの端を結ぶ 1 本の線にする（`cableItemId` が入り、`connectionIds` は 2 つ。`warning` は、2 つの結線のどちらかにあれば、それ）。それ以外の結線は、そのままの線（`cableItemId` は null）。`directionWarning` は、線の両端のポートの向きが、`in` と `in`、または `out` と `out` のとき true（どちらかが `none` なら false）。定義が見つからない実物、端の実物が見つからない結線は、捨てずに誤りを投げる（サーバの内容が壊れている）。
    - `handleId(portId: number): string`、`nodeId(itemId: number): string`
  - `labels.ts`：`itemTitle(item, definition): string`（実物の名前。無ければ、メーカー、型番、製品名を空白でつないだもの）、`cableLabel(item, definition): string`（題名と、長さがあれば「2 m」「50 cm」。実物の長さが無ければ、定義の長さ）
  - 画面の決まり
    - 読み込み中、404（「場所が見つかりません」と、一覧へのリンク）、通信の失敗（やり直す）。
    - 実物が 0 個：「実物を置いてください」（置く操作は Task 10）。
    - 箱：題名と、ポートの一覧（表示名と形）。ポートごとに、端子を 1 つ。入力の端子は左、出力の端子は右、指定なしは左。箱の種類（機器、ケーブル、アダプタ）が、見た目でわかる。
    - 線：ケーブルの線には、ラベル。`warning` か `directionWarning` がある線は、色と、線の形（色だけに頼らない）で区別する。
    - 箱を動かして離す → 動いた箱の位置を `saveLayout` で保存する。保存の失敗 → 「位置を保存できませんでした」と出し、`graph` を取り直す（図が、保存されていない位置のまま残らない）。
    - 拡大縮小と、全体を収める操作。図のライブラリの表示は残す。
    - 配色：`prefers-color-scheme` に合わせる。
    - 幅 390px：図は画面の幅に収まり、ページは横に動かない。指で、箱を動かせる。
  - jsdom では React Flow の大きさの計測が働かない。`DiagramPage.test.tsx` は、読み込み、404、0 個の文、保存の失敗の扱いを確かめる（必要なら、`Diagram` をにせものに差し替える）。図そのものは、`model.test.ts` と、Task 11 の e2e で確かめる。

- [ ] **Step 1: 公式の文書を読む**（v13 の、独自の箱、複数の端子、独自の線、変更の受け取り方、配色、タッチ）。読んだページの URL を、報告に書く。
- [ ] **Step 2: 失敗するテストを書く**
  - `model.test.ts`：出力と出力を直接つなぐ → `directionWarning`。出力と出力を、2 ポートのケーブルでつなぐ → `directionWarning`。出力と入力、出力と指定なし → false。片方だけつながったケーブル（箱のまま）の線 → false。機器 2 台を直接つなぐ → 箱 2、線 1（`cableItemId` は null）。機器 2 台を 2 ポートのケーブルでつなぐ → 箱 2、線 1（`cableItemId` あり、`connectionIds` 2 つ、ラベルあり）。片方だけつながったケーブル → 箱 3、線 1。3 ポートのケーブル（分岐）→ 箱として残る。ケーブルの片方の結線に `warning` → 線に `warning`。`connectionId` が、つながっているポートにだけ入る。定義の無い実物 → 投げる。
  - `labels.test.ts`：名前あり／なし、メーカーだけ空、長さ 200 → 「2 m」、50 → 「50 cm」、150.5 → 「150.5 cm」、実物の長さが定義より優先。
  - `DiagramPage.test.tsx`：上に書いた 4 つ。
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint && pnpm --dir web build`
Expected: すべて通る。ビルドの出力で、最初に読み込む JavaScript と、図の分の大きさ（gzip 後）を控えて、報告に書く。最初の分が、115 kB を超えたら、理由を調べて報告する。

手元で開いて（`scripts/dev.sh`）、API で実物と結線を入れ、幅 1280 と 390、明るい配色と暗い配色で、画像を撮って確かめる。

- [ ] **Step 5: Commit**（`feat(web): 結線図を描く。箱の位置を保存する`）

---

### Task 10: 画面：結線図を編集する

**Files:**
- Create: `web/src/places/diagram/AddItemDialog.tsx`, `web/src/places/diagram/ConnectDialog.tsx`, `web/src/places/diagram/SelectionPanel.tsx`, `web/src/places/diagram/ConnectionList.tsx`, `web/src/places/diagram/cables.ts`, `web/src/places/diagram/useDiagramActions.ts`
- Modify: `web/src/places/DiagramPage.tsx`, `web/src/places/diagram/Diagram.tsx`, `web/src/index.css`
- Test: それぞれの `*.test.tsx`、`cables.test.ts`

**Interfaces:**
- Consumes: Task 8 の `api.ts`、Task 9 の `model.ts`、`useBusy`、定義の一覧（既存の `definitionKeys.mine()` と `listMine`）
- Produces:
  - `cables.ts`：`freeCables(graph: Graph): Item[]`（この場所の、2 ポートで、どこにもつながっていないケーブルの実物）、`cableDefinitions(mine: Summary[]): Summary[]`（種類がケーブルで、`port_count` が 2 の、自分の定義）
  - 画面の決まり
    - **実物を置く**：「実物を置く」→ 自分の定義から選ぶ（語で絞れる。種類の印つき）。名前（任意）。置く位置は、いま見えている範囲の中央の近くで、ほかの箱と重ならないように少しずらす。自分の定義が 0 件 → 「先に、定義を登録するか、ほかの人の定義を取り込んでください」と、2 つのリンク。409 `TOO_MANY` → 「この場所の実物は 300 個までです」。
    - **つなぐ**：端子から端子へ引く。タッチでは、端子を順にタップする。すでにつながっている端子からは、引けない。引いた後に、選ぶ：
      - 「直接つなぐ」（両端が同じ実物のときは、出さない）
      - 「ケーブルをはさむ」：この場所の、つながっていないケーブル（`freeCables`）か、自分のケーブルの定義（`cableDefinitions`）から選ぶ。どちらも 0 件 → 「2 つのポートを持つケーブルの定義がありません」と、定義の登録へのリンク。
      - 「やめる」
    - つないだ結果に `warning` がある → 「形が合っていません（HDMI と USB-C）。つないだままにできます」「オスとメスの組み合わせが合っていません。つないだままにできます」「出力と出力（または、入力と入力）がつながっています。つないだままにできます」を、消せる知らせとして出す。
    - 409 `PORT_TAKEN` → 「そのポートは、すでにつながっています」と出し、`graph` を取り直す。404 → 「見つかりません。ほかの画面で消された可能性があります」と出し、取り直す。
    - **選んだものの操作**（`SelectionPanel`）：
      - 箱：名前を変える。ケーブルなら、長さ（cm）。「実物を消す」（「この実物の結線 N 本も消えます」と確かめる）。定義の表示へのリンク。
      - ケーブルの線：長さ。「ケーブルを替える」（選び方は、はさむときと同じ）。「外す（ケーブルは残す）」。「ケーブルごと消す」。
      - 直接の線：「線を消す」。
    - **結線の一覧**（`ConnectionList`。図の下。図を使わなくても読めて、消せる）：1 行に、「実物の題名 — ポートの表示名」と相手、あいだのケーブル、警告。行ごとに「外す」。
    - 保存の途中は、同じ操作を重ねて送らない（`useBusy`）。保存が終わったら、`graph` と `['places']`、関わる定義の表示（`item_count`）の問い合わせを、古い扱いにする。
    - キーボード：置く、選んだものの操作、結線の一覧は、キーボードだけで使える。線を引く操作は、マウスかタッチ（一覧から外すことは、キーボードでできる）。

- [ ] **Step 1: 失敗するテストを書く**
  - `cables.test.ts`：片方がつながったケーブル、3 ポートのケーブル、機器は、`freeCables` に入らない。
  - `AddItemDialog`：語で絞る。選んで置く → `addItem` に、定義の id、名前、整数の位置。0 件の文とリンク。409 の文。
  - `ConnectDialog`：両端が同じ実物 → 「直接つなぐ」が無い。ケーブルを選ぶ → `connect` に `via.item_id`。定義を選ぶ → `via.definition_id` と位置。0 件の文。2 回押しても 1 回。
  - `SelectionPanel`：箱、ケーブルの線、直接の線のそれぞれで、出る操作と、呼ばれる API。消す前の確かめの文に、本数。
  - `ConnectionList`：ケーブルをはさんだ結線が 1 行になる。警告の文。「外す」で、2 つの結線を消す。
  - `DiagramPage`：`warning` の知らせ。409 と 404 の文と、取り直し。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 確かめる**

Run: `pnpm --dir web exec vitest run && pnpm --dir web exec tsc -b && pnpm --dir web exec oxlint && pnpm --dir web build && scripts/test.sh`
Expected: すべて通る。

手元で、機器 2 台とケーブルを置き、つなぐ、替える、外す、消す、を通して行い、幅 1280 と 390、明るい配色と暗い配色で、画像を撮って確かめる。タッチの操作（端子を順にタップ）は、Playwright のタッチの設定で確かめる。

- [ ] **Step 4: Commit**（`feat(web): 結線図で、実物を置く、つなぐ、ケーブルを替える、消す`）

---

### Task 11: 通しの確認（Playwright）

**Files:**
- Modify: `e2e/tests/fixtures.ts`（`createPlace`、`addItem`、`connect`、`getGraph` の補助。API で準備する）
- Create: `e2e/tests/places.spec.ts`, `e2e/tests/diagram.spec.ts`

**決まり**
- 利用者は、テストごと・幅ごとに別（`e2e-` で始まるアドレス）。終わったら退会で消す（場所、実物、結線も消える）。
- 図の端子と箱は、役割と名前で探せるようにする（Task 9、10 の部品に、名前が付いていること。足りなければ、部品に名前を足す。その変更は、この Task に含めてよい）。
- 固定の待ち時間を使わない。

**テスト**

`places.spec.ts`
1. 場所を作る → 結線図へ進む → 一覧に戻ると、名前と「0 個」がある。
2. 名前を変える。消す（確かめの文に、実物の数）。
3. ほかの人の場所の URL を開く → 「場所が見つかりません」。

`diagram.spec.ts`
1. **置いて、つなぐ**：画面から、機器を 2 台置く。端子から端子へ引き、「ケーブルをはさむ」で定義を選ぶ → 線が 1 本、ラベルにケーブルの名前と長さ。再読み込みしても、同じ。結線の一覧に 1 行。
2. **直接つなぐと、警告**：形の違うポートを直接つなぐ → 知らせの文。線は残る。再読み込みしても、警告の印がある。HDMI の出力と出力を、ケーブルをはさんでつなぐ → 向きの知らせの文。出力と入力では、出ない。
3. **1 つのポートに 1 つ**：つながっている端子からは、引けない。API で先に相手をつないでから（別のタブの代わり）、画面でつなぐ → 「そのポートは、すでにつながっています」。
4. **箱を動かす**：箱をドラッグ → 再読み込みしても、動かした位置にある（API の `graph` の位置が、変わっている）。
5. **ケーブルを替える、外す**：線を選ぶ →「ケーブルを替える」→ ラベルが変わり、元のケーブルが箱として現れる。「外す」→ 線が消え、ケーブルの箱が残る。
6. **使っているものは消せない**：定義の表示に「実物が 2 個あります」と出て、「消す」が無い。変更のページで、使っているポートを消して保存 → ポートの名前入りの文。入力は残る。
7. **定義を直すと、図に出る**：ポートの名前を変えて保存 → 結線図を開くと、新しい名前。
8. **実物を消す**：確かめの文に結線の本数 → 箱と線が消える。
9. **幅 390 のタッチ**：端子を順にタップして、つなげる。ページは横に動かない（`document.documentElement.scrollWidth <= innerWidth`）。
10. **最初の読み込みに、図のライブラリが入らない**：`/definitions` を開いたときに読み込まれる JavaScript のファイルに、図の分のファイルが無い。`/places/:id` を開くと、読み込まれる。

- [ ] **Step 1: テストを書く。ファイルごとに、期待をわざと違えて、失敗することを確かめる**
- [ ] **Step 2: 確かめる**

Run: `scripts/test.sh`（3 回続けて）と、`scripts/rehearse-deploy.sh`
Expected: どれも exit 0。migrate が `0006`〜`0009` を適用する。`e2e-` の利用者が残らない。

- [ ] **Step 3: Commit**（`test(e2e): 場所と結線図の通しの確認`）

---

### Task 12: 確認用の環境へ出し、記録を書く

この Task は、利用者と一緒に進める。利用者の操作と承認が要る箇所を **【利用者】** と書く。エージェントは、`.env.*` と `.private-names` の中身を表示しない。

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（9.3 節に、実測の結果を足す）
- Create: `docs/journal/05-wiring.md`
- Create（Git の管理外）: `articles/05-wiring.md`

- [ ] **Step 1: 【利用者の承認】ブランチを push し、CI が通ることを確かめる**（push の前に、実名の検査。件数だけを出す）
- [ ] **Step 2: 【利用者の承認】確認用の環境へデプロイする**

Run: `scripts/deploy.sh staging --yes`
Expected: migrate が `0006`〜`0009` を適用。smoke がすべて OK。送ったファイルの数と、かかった時間を控える。

- [ ] **Step 3: 【利用者】ブラウザで、確かめる**
  1. 場所を作り、登録済みの定義から、実物を 2 つ以上置く。
  2. ケーブルの定義（ポート 2 個）を登録して、機器と機器を、ケーブルをはさんでつなぐ。
  3. 箱を動かし、再読み込みして、位置が残っている。
  4. 線を選んで、外す。実物を消す。
  5. スマホで、図を開く。指で箱を動かす。端子を順にタップしてつなぐ。ピンチで拡大する。
  6. 区切り 4 で確かめられなかった点（定義の変更と削除、メモに `select * from users` を書いたときの文）。
- [ ] **Step 4: 実測の結果を、設計書の 9.3 節に書く**（テーブルの追加、送ったファイルの数と時間、JavaScript の大きさ（最初の分と、図の分）、場所の内容の取得の時間（実物が少ないうちの値）、タッチでの箱の移動（9.1 の「実機で確かめる」の答え））
- [ ] **Step 5: 記録と、記事の下書きを書く**
  - `docs/journal/05-wiring.md`：決めたことと理由（ケーブルも実物、結線の持ち方、ポートの向き、形とオス・メスの判定をサーバの 1 か所に、外部キーは CASCADE でアプリが守る、位置のまとめての保存、図のページを後から読み込む）、詰まった点と解決、実測、ライトにない機能を使っていないことの確認、後に回したこと。実名を書かない。
  - `articles/05-wiring.md`：編集できる図を、ライブラリで作る。ケーブルをどうモデルにするか。「消せないもの」を、レンタルサーバの MySQL でどう守るか。図のライブラリを入れても、最初の表示を重くしない方法。スマホでの操作。利用者が書き足すところは【 】で示す。
- [ ] **Step 6: Commit**（`docs: 区切り 5 の記録と、結線図の実測`）
- [ ] **Step 7: 【利用者の承認】main にマージする**（本番へのデプロイは、行わない）

---

## この計画の後

- **区切り 6（配置図とケーブルの長さ）**：部屋、家具、実物の配置図での位置、向き、高さ。ケーブルの長さの目安。React Flow の、親の箱の中の子の箱。
- **区切り 7（PWA と公開リンク）**：場所ごとの読み取り専用のリンク（図の、編集を止めた表示）。通信がないときの表示。
- **区切り 8（運用）**：報告、管理者が定義を隠す操作、回数制限、検索の索引。区切り 4 から持ち越した 3 点（取り込みで「ケーブルの長さ」だけを選んだとき、ログインが切れたときの入力、送り直した直後のフォーカス）。本番へのデプロイ。お試しのライトでの確認。
- この計画で作らないと決めたもの：実物を別の場所へ移す操作。図の中での定義の登録。つなぐ前の、合わない組の確認。必要になったら、後の区切りで足す。
