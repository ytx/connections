# 配置図とケーブルの長さ（区切り 6）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 場所の中に部屋を作り、家具と実物を cm 単位で置く配置図を、ブラウザで編集して保存できるようにする。両端が同じ部屋にあるケーブルに、直線距離を並べて出し、長さが足りないかもしれないものを知らせる。

**Architecture:** `rooms`、`furniture` の 2 つのテーブルを足し、`items` に配置の列（部屋、位置、向き、床からの高さ）を足す。位置は、いつも部屋の左上を原点とした cm の整数で持つ。部屋・家具・配置は、いまの `GET /places/{id}/graph` に足して、結線図と同じ 1 回の取得で返す。配置図は React Flow で描き、結線図と同じ後読みの分に入れる。「家具の上にある」ことと、ケーブルの直線距離は、保存せず、画面の 1 か所で位置から計算する。

**Tech Stack:** 区切り 5 と同じ（PHP 8.3〜8.5、MySQL 8.4、React 19 + TypeScript + Vite、React Router、TanStack Query、`zod/mini`、`@xyflow/react` 13、Vitest、PHPUnit 12、Playwright）。ライブラリは増やさない。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`（5.1 言葉、5.7 配置図、5.8 ケーブルの長さの目安、6.6 データ（ロックの順を含む）、9.1 React Flow、9.3 実測）

**ブランチ:** `feat/floor-plan`

## 設計書からの変更と、私の判断

実装の前に、Task 1 の最初の手順で、設計書をこのとおりに直す（5.7、5.8、6.6。「私の判断」と書き添える）。

- **位置は、部屋の左上を原点とした cm の整数。** 右が x、下が y。家具の位置は左上の角、実物の位置は**中心**（向きを変えても中心は動かない。大きさの分からない実物にも使える。距離の計算も中心を使う）。
- **`items` に家具の列を持たない**（設計書 6.6 の表を直す）。「家具の上にある」は、実物の中心が家具の長方形の中にあること、として、位置から求める。重なった家具では、面積の小さいほうに乗っているとする。2 か所に持つと食い違うため。家具を動かすと、その上の実物も一緒に動く（画面が、両方の新しい位置を 1 回の保存で送る）。家具を消しても、実物はその位置に残る。
- **家具は、床からの高さを持たない。** 実物の高さは、実物ごとに入れる。
- **実物の向きは 0、90、180、270。** 90 と 270 では、幅と奥行きを入れ替えて描く。
- **大きさのない実物は、直径 20 cm の丸で描く。** 定義の幅と奥行きの両方があるときだけ、その大きさの長方形で描く。
- **部屋に置けるのは、機器とアダプタ。** ケーブルを置こうとすると 422。
- **1 つの実物が置かれる部屋は、1 つ。** 同じ場所の部屋に限る。置かないままでもよい（結線図だけ使う人のため）。
- **部屋を消すと、家具は消え、実物は「置いていない」に戻る**（実物そのものは消えない）。
- **部屋や家具を小さくして、中のものがはみ出すときは、422 で断る。** 中のものが、いつも部屋の中にあることを保つ。実物は中心が部屋の中、家具は長方形の全体が部屋の中。
- **上限**：1 つの場所の部屋は 20 個まで、1 つの部屋の家具は 100 個まで。大きさは、部屋が 50〜5000 cm、家具が 5 cm〜部屋の大きさ、実物の高さが 0〜500 cm。
- **図の倍率は、1 cm を 2 px。** モデルと API は cm、図に渡すときだけ px に直す。変換は 1 か所。拡大は 4 倍まで。実機で合わなければ、定数を変えて、記録に書く。
- **直線距離は、画面で計算する**（公開リンクの画面でも同じ計算を使うため。サーバには持たない）。対象は、結線図で 1 本の線になるケーブル（2 ポートで両端がつながっている）で、両端の相手がどちらも同じ部屋に置かれているもの。両方の高さが入っているときだけ、高さの差を含める。ケーブルの長さは、実物ごとの上書き、なければ定義の長さ。長さが距離より短いときに「足りないかもしれない」。長さが分からないケーブルは、距離だけを出す。
- **配置図の線は、両端の実物の中心を結ぶ直線。** ケーブルをはさまない結線（アダプタを直接さす、など）も、ラベルのない線で描く。片方しかこの部屋にない線は描かず、文字の一覧に「別の部屋へ」と出す。
- **配置図では、結線を編集しない**（設計書のとおり）。線は選べない。
- **配置図の下にも、文字の一覧を置く**（置いてある実物と位置、ケーブルと長さと距離）。結線図と同じ理由。
- **場所のページに、「結線図」と「配置図」の切り替えを置く。** 配置図は `/places/:id/plan`（部屋の一覧と、最初の部屋）と `/places/:id/plan/:roomId`。
- **区切り 5 から持ち越した点のうち、この区切りで直すもの**
  - 出力から入力へのふつうの線が、間の箱の下を通り、その箱の端子につながって見える（Task 2）。
  - 端子をタップすると、その箱も選ばれてパネルが出る（Task 2）。
  - 定義を直しても、開いている図が古いまま（Task 2）。
  - 実物の名前の変更と削除が、古いロックの形のまま（Task 1）。
- **この区切りでは入れないもの**
  - つなぎ方を選ぶ画面が開くと図が下へ押し出される点、幅 390 で全体を収めると字が小さい点。利用者の確認で、動きは大丈夫との返事。区切り 7（スマホと PWA）で、スマホの画面をまとめて見直す。
  - 区切り 5 の確認で出た、そのほかの小さな指摘。区切り 8。
  - 公開リンク、通信がないときの表示（区切り 7）。
  - 壁やドア、L 字の部屋、ケーブルの通り道の指定（設計書の対象外）。
- **本番へのデプロイは、行わない**（最後の区切りでまとめて行う。利用者の決定）。

## Global Constraints

> **読み替え（実行中に決めた）**：はみ出しの誤りの欄は、横にはみ出すなら `x_cm`（大きさを変える操作なら `width_cm`）、縦だけなら `y_cm`（大きさを変える操作なら `depth_cm`）、位置の保存では `furniture` か `items`（本文の `fields.x_cm` などは例と読み替える）。404 の文は「見つかりません。ほかの画面で消された可能性があります」（結線図と同じ 1 つの文。本文の「見つかりませんでした。…」は、これに読み替える）。部屋を縮めるときの検査は、家具の分を Task 4、実物の分を Task 5 で入れた。本文は、実行の記録として書き換えない。

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron を使わない（この計画では 0 個）。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。PHP の設定を `.htaccess` や php.ini に書かない。JSON は `Response` が作る（サーバの `serialize_precision` は 17。`json_encode` を直接、応答に使わない）。
- Composer で入れる実行時のライブラリは `firebase/php-jwt` の 1 個だけ。画面のライブラリも増やさない。
- API の認証に `Authorization` ヘッダを使わない。ログインは Cookie（`AuthController::requireUser`）。
- テーブルの変更は、`api/migrations/` の番号付きの SQL。1 ファイルに 1 文。名前は `^\d{4}_[a-z0-9_]+\.sql$`。型と文字コードの書き方は、`0007`、`0008` に合わせる。この計画の番号は `0010`〜`0012`。
- SQL は、すべてプレースホルダ。時刻は、注入した時計（UTC）から渡す。`NOW()` を使わない。
- 応答の誤りの形は `{"error":{"code":"…","message":"…"}}`。入力の誤りは 422 `VALIDATION` で、`error.fields`（欄の名前 → 日本語の文）を足す。一番上の段の余計なキーは 422。
- 消す操作と、位置の保存の応答は **200 `{"ok":true}`**（区切り 5 と同じ。204 を使わない）。
- **ほかの人の場所、部屋、家具、実物は、読むことも書くこともできない。あることも教えない（404 `NOT_FOUND`）。**
- **ロックの順は、設計書 6.6 のとおり。** 場所の中の書き込みは、トランザクションの最初の文で、場所の行を `FOR UPDATE` で押さえる。場所の id が要求に無いとき（`/rooms/{id}`、`/furniture/{id}`、`/items/{id}`）は、トランザクションの前に読んでおく。判断に使う読み（数、はみ出し、持ち主）は、ロックの後に置く。
- 部屋、家具、実物の名前、位置、定義の内容、メールアドレスを、ログに書かない。
- WAF を無効にしない。除外の規則を足さない。
- 秘密の値、実際のドメイン名、ホスト名、アカウント名、メールアドレス、Google のクライアント ID を、リポジトリのファイルに書かない。例には `connections.example.com` と `user@example.com` を使う。
- 最初に読み込む JavaScript は、gzip 後で 118 kB 以下（いまは 115.6 kB）。配置図は、結線図と同じく、開いたときにだけ読み込む。
- 画面の文は日本語。操作は、キーボードでもできる。送信中のボタンは `aria-disabled`、二重の送信は `useBusy`（区切り 5 と同じ）。
- 見た目を変えた Task は、幅 1280 と 390 の画像を撮り、報告に場所を書く。
- コミットは `feat/floor-plan` に行う。main へのマージと push、確認用の環境へのデプロイは、利用者の指示を受けてから。

## Review Focus

1. **ほかの人のものに届く道**：ほかの人の部屋・家具の変更と削除、ほかの人の部屋へ自分の実物を置く、自分の部屋へほかの人の実物を置く、別の場所の部屋へ置く、位置の保存に別の部屋の家具や実物の id を混ぜる。どれも 404 か 422 で、何も書き換えない。→ Task 3、4、5
2. **部屋の外に出る道**：範囲の外の位置、小数、文字、向きに 45、ケーブルを置く、部屋を縮める、家具を広げる、家具を部屋の端から外へ動かす。どれも 422 で、何も書き換えない。部屋を消した後の実物は「置いていない」になり、結線は残る。500 にならない。→ Task 3、4、5
3. **距離の計算の境目**：高さが片方だけ（含めない）、長さの分からないケーブル（距離だけ）、実物ごとの上書きの長さ、長さと距離がちょうど同じ（知らせない）、片方が別の部屋（計算しない）、片方が置いていない、相手がアダプタ、相手がケーブル（鎖。対象外）、同じ実物の 2 つのポート（距離 0）。→ Task 7
4. **cm と px の往復**：動かしていない箱の位置が、保存のたびにずれない。向きを変えても中心が動かない。家具を動かしたとき、上の実物だけが同じだけ動き、床の実物は動かない。重なった家具では、小さいほうに乗る。→ Task 7
5. **図と、サーバの内容のずれ**：保存の失敗（図が、保存されていない位置のまま残らない）。別のタブで部屋が消された後の操作（404 を伝えて、部屋の一覧へ）。結線図で実物を消した・つないだ後に配置図を開く（同じ取得の結果を使う）。定義の大きさを直した後に配置図を開く。→ Task 2、7、8

---

### Task 1: 設計書の直しと、実物の書き込みのロックの形

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`、`CLAUDE.md`（計画の行を足す。ブランチの例を `feat/floor-plan` に）
- Modify: `api/src/Places/Items.php`
- Modify: `api/tests/Places/ItemLockOrderTest.php`

**Interfaces:**
- Consumes: `Places::ownedBy(int $placeId, int $ownerId, bool $forUpdate = false): ?array`、`Tests\Places\RecordingPdo`
- Produces: `Items::placeIdOf(int $itemId): ?int`（トランザクションの外で読む。後の Task が、`/items/{id}` の書き込みに使う）。`Items::update`・`Items::delete` は、トランザクションの最初の文が、場所の行の `FOR UPDATE`。`lockPlaceOf` は消す。

- [ ] **Step 1: 設計書を直す**（上の「設計書からの変更と、私の判断」のとおり。6.6 のロックの順の「古い形のまま」の文を消す）
- [ ] **Step 2: 失敗するテストを書く**（`ItemLockOrderTest`：`update` と `delete` で、トランザクションの中の最初の文が `places` への `FOR UPDATE`。場所の id を読んだ後に、実物が別の場所のものに変わっていた・消えていた → 何も書き換えず、見つからない扱い）
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`
Expected: すべて通る。

- [ ] **Step 5: Commit**（`docs: 区切り 6 の決めごとを設計書に書く`、`fix(api): 実物の変更と削除で、最初に場所の行を押さえる`）

---

### Task 2: 結線図の持ち越し

**Files:**
- Modify: `web/src/places/diagram/route.ts`、`route.test.ts`、`CableEdge.tsx`、`Diagram.tsx`（線に、間の箱を渡すところ）
- Modify: `web/src/places/diagram/ItemNode.tsx`、`useConnecting.ts`、`ItemNode.test.tsx`
- Modify: `web/src/definitions/api.ts`、その test
- Modify: `e2e/tests/diagram.spec.ts`

**Interfaces:**
- Consumes: `sameSideRoute(s, t, side, a, b, obstacles)`、`Route`、`Rect`、`Point`（`route.ts`）、`placeKeys`（`places/api.ts`）
- Produces: `oppositeSideRoute(s: Point, t: Point, a: Rect, b: Rect, obstacles: Rect[]): Route | null`。間に箱が無ければ null（これまでのベジェ曲線を使う）。あれば、どの箱の長方形（12 px の余白つき）とも交わらない折れ線と、箱と重ならないラベルの位置を返す。

- [ ] **Step 1: 失敗するテストを書く**
  - `route.test.ts`：間に箱が無い → null。横に 3 台並べ、左の出力と右の入力 → 道のどの線分も、真ん中の箱（余白つき）と交わらない。ラベルの位置が、どの箱とも重ならない。間の箱が 2 つ。間の箱が上下にずれていて、線に触れない → null。乱数で 2000 通りの配置を作り、返った道が、両端以外の箱と交わらない。
  - `ItemNode.test.tsx`：端子を押しても、箱の選択が起きない（つないでいる途中の 2 つ目の端子でも）。箱の本体を押すと、選ばれる。
  - `definitions/api` の test：定義の保存、削除、取り込みの後に、`placeKeys` の graph の取得が、古い扱いになる。
- [ ] **Step 2: 実装する**（線の通り道は、同じ側の線と同じ考え方で、上か下の空いているほうを回る。選んだ線、警告の線の見た目は変えない）
- [ ] **Step 3: 通しの確認を足す**（`diagram.spec.ts`：横に 3 台並べて左と右をつなぐ → 線の path の外接の長方形が、真ん中の箱の上端より上か、下端より下まで伸びている。幅 390 で端子をタップしても、「選んだもの」のパネルが出ない）
- [ ] **Step 4: 画像を撮る**（1280 と 390。横に 3 台並べた図）
- [ ] **Step 5: 確かめる**

Run: `pnpm --dir web test`、`pnpm --dir web build`、`scripts/test.sh`
Expected: すべて通る。最初の JavaScript が 118 kB 以下。

- [ ] **Step 6: Commit**（`fix(web): 線が、間の箱の端子につながって見えないようにする`、`fix(web): 端子を押しても、箱が選ばれないようにする`、`fix(web): 定義を直したら、図を取り直す`）

---

### Task 3: テーブルと、部屋の API

**Files:**
- Create: `api/migrations/0010_create_rooms.sql`、`0011_create_furniture.sql`、`0012_add_plan_to_items.sql`
- Create: `api/src/Places/Rooms.php`、`RoomController.php`、`RoomInput.php`、`TooManyRooms.php`、`OutOfRoom.php`
- Modify: `api/src/Kernel.php`、`api/src/Places/Graph.php`
- Create: `api/tests/Places/PlanTablesTest.php`、`RoomEndpointTest.php`、`RoomInputTest.php`、`RoomLockOrderTest.php`
- Modify: `api/tests/Places/PlaceCase.php`、`GraphEndpointTest.php`

**テーブル**（id と時刻の型は `0007` に合わせる）

| テーブル | 列 |
|---|---|
| `rooms` | `id`、`place_id`（places、CASCADE）、`name` VARCHAR(60)、`width_cm` INT、`depth_cm` INT、`created_at`、`updated_at`。INDEX(`place_id`) |
| `furniture` | `id`、`room_id`（rooms、CASCADE）、`name` VARCHAR(60)、`x_cm` INT、`y_cm` INT、`width_cm` INT、`depth_cm` INT、`created_at`、`updated_at`。INDEX(`room_id`) |
| `items`（列を足す。1 つの ALTER） | `room_id` NULL（rooms、**SET NULL**）、`plan_x_cm` INT NULL、`plan_y_cm` INT NULL、`rotation` SMALLINT NOT NULL DEFAULT 0、`height_cm` DECIMAL(5,1) NULL。INDEX(`room_id`) |

**Interfaces:**
- Consumes: `NameInput::parse`、`Places::ownedBy`、`Ids::path`、`PlaceCase`
- Produces:
  - `RoomInput::size(mixed $raw, int $min, int $max): int`（整数だけ。小数、文字列、範囲の外は `\InvalidArgumentException`。文は欄に出す日本語）。`RoomInput::MIN_ROOM = 50`、`MAX_ROOM = 5000`
  - `Rooms::MAX_PER_PLACE = 20`
  - `Rooms::find(int $roomId): ?array`（`id`、`place_id`、`name`、`width_cm`、`depth_cm`。トランザクションの外で、場所の id を知るのに使う）
  - `Rooms::inLockedPlace(int $roomId, int $placeId): ?array`（場所の行を押さえた後に読む。その場所の部屋でなければ null）
  - `OutOfRoom`（例外。はみ出す。コントローラが 422 にする）
  - API（すべて、ログインが要る）
    - `POST /places/{id}/rooms` 本文 `{"name","width_cm","depth_cm"}` → 201 `{"room": Room}`。21 個目は 409 `TOO_MANY`
    - `PUT /rooms/{id}` 本文 `{"name","width_cm","depth_cm"}`（3 つとも要る）→ 200 `{"room": Room}`。中の家具（長方形の全体）か実物（中心）がはみ出す → 422（`fields.width_cm` か `fields.depth_cm` に「中のものが、はみ出します」）
    - `DELETE /rooms/{id}` → 200 `{"ok":true}`（家具は消える。実物は `room_id` が NULL になる）
    - `Room = {"id","name","width_cm","depth_cm"}`
  - `GET /places/{id}/graph` に足す：`rooms`（作った順）、`furniture`（空の配列。Task 4 で入る）。`items[]` に `room_id`、`plan_x_cm`、`plan_y_cm`、`rotation`、`height_cm`。`definitions[]` に `width_cm`、`depth_cm`、`height_cm`
  - `PlaceCase::room(array $cookies, int $placeId, array $over = []): array`（既定は 名前「書斎」、400 × 300）

- [ ] **Step 1: 失敗するテストを書く**
  - `PlanTablesTest`：2 つのテーブルと、足した列、索引、外部キーがある。場所を消すと、部屋と家具が消える。部屋の行を消すと、家具が消え、実物の `room_id` が NULL になり、実物と結線は残る。利用者を消すと、全部が消える。
  - `RoomInputTest`：50 と 5000 は通る。49、5001、12.5、`"100"`、null、配列は誤り。
  - `RoomEndpointTest`：作る → graph の `rooms` に出る。変える。消す。ログインなしは 401。ほかの人の場所への POST、ほかの人の部屋への PUT・DELETE は 404 で、行は変わらない。21 個目は 409。名前が空、幅が 49、キーが足りない、余計なキーがある → 422。graph の実物に、足した 5 つのキーがあり、置いていない実物は `room_id` が null、`rotation` が 0。定義の大きさが graph に出る（12.3 が 12.3 のまま）。
  - `RoomLockOrderTest`：3 つの書き込みで、トランザクションの最初の文が、場所の行の `FOR UPDATE`。
- [ ] **Step 2: 実装する**（上限は、場所の行を押さえてから数える）
- [ ] **Step 3: 確かめる**

Run: `docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit'`、`scripts/rehearse-deploy.sh`
Expected: すべて通る。稽古で `0010`〜`0012` が適用される。

- [ ] **Step 4: Commit**（`feat(api): 部屋と家具のテーブル、部屋の API`）

---

### Task 4: 家具の API

**Files:**
- Create: `api/src/Places/Furniture.php`、`FurnitureController.php`、`TooManyFurniture.php`
- Modify: `api/src/Kernel.php`、`api/src/Places/Graph.php`、`api/src/Places/Rooms.php`（縮めるときの、家具のはみ出しの検査）
- Create: `api/tests/Places/FurnitureEndpointTest.php`、`FurnitureLockOrderTest.php`
- Modify: `api/tests/Places/PlaceCase.php`、`RoomEndpointTest.php`

**Interfaces:**
- Consumes: `Rooms::find`、`Rooms::inLockedPlace`、`RoomInput::size`、`OutOfRoom`、`NameInput::parse`
- Produces:
  - `Furniture::MAX_PER_ROOM = 100`、`RoomInput::MIN_FURNITURE = 5`
  - `Furniture::find(int $furnitureId): ?array`（`room_id`、`place_id` を含む。トランザクションの外で読む）
  - `Furniture::fits(int $x, int $y, int $w, int $d, int $roomW, int $roomD): bool`（static。`0 <= x`、`0 <= y`、`x + w <= roomW`、`y + d <= roomD`）
  - API
    - `POST /rooms/{id}/furniture` 本文 `{"name","x_cm","y_cm","width_cm","depth_cm"}` → 201 `{"furniture": Furniture}`。101 個目は 409 `TOO_MANY`。部屋からはみ出す → 422（`fields.x_cm` に「部屋の外に出ます」）
    - `PUT /furniture/{id}` 本文 `{"name","width_cm","depth_cm"}`（3 つとも要る。位置は Task 5 の保存で変える）→ 200 `{"furniture": Furniture}`。はみ出す → 422（`fields.width_cm`）
    - `DELETE /furniture/{id}` → 200 `{"ok":true}`（実物は動かない）
    - `Furniture = {"id","room_id","name","x_cm","y_cm","width_cm","depth_cm"}`
  - graph の `furniture` に、その場所の全部の部屋の家具が、id の順に入る
  - `PlaceCase::furniture(array $cookies, int $roomId, array $over = []): array`（既定は 名前「机」、位置 (50, 50)、120 × 60）

- [ ] **Step 1: 失敗するテストを書く**
  - `FurnitureEndpointTest`：作る → graph に出る。名前と大きさを変える。消す。ほかの人の部屋・家具は 404 で、行は変わらない。101 個目は 409。位置が負、右端が部屋の幅を 1 cm 超える、幅が 4、小数 → 422。ちょうど壁に付く（`x + w == 部屋の幅`）は通る。家具を広げてはみ出す → 422 で、行は変わらない。
  - `RoomEndpointTest` に足す：家具の右端より狭く部屋を縮める → 422 で、行は変わらない。家具がちょうど収まる幅は通る。
  - `FurnitureLockOrderTest`：3 つの書き込みで、最初の文が、場所の行の `FOR UPDATE`。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 確かめる**（Task 3 と同じコマンド）
- [ ] **Step 4: Commit**（`feat(api): 家具を置く、変える、消す`）

---

### Task 5: 実物の配置と、部屋の中の位置の保存

**Files:**
- Create: `api/src/Places/Placement.php`、`PlacementController.php`、`PlacementInput.php`
- Modify: `api/src/Kernel.php`、`api/src/Places/Rooms.php`（縮めるときの、実物のはみ出しの検査）
- Create: `api/tests/Places/PlacementEndpointTest.php`、`RoomLayoutEndpointTest.php`、`PlacementInputTest.php`、`PlacementLockOrderTest.php`
- Modify: `api/tests/Places/PlaceCase.php`、`RoomEndpointTest.php`

**Interfaces:**
- Consumes: `Items::placeIdOf`、`Rooms::find`、`Rooms::inLockedPlace`、`Furniture::fits`、`OutOfRoom`
- Produces:
  - `PlacementInput::rotation(mixed $raw): int`（0、90、180、270 の整数だけ）、`PlacementInput::height(mixed $raw): ?float`（null か、0〜500。小数は 1 桁まで）
  - API
    - `PUT /items/{id}/placement`
      - 本文 `{"room_id": null}`（このキーだけ）→ 部屋から外す。位置と向きと高さも消す（`rotation` は 0）
      - 本文 `{"room_id","x_cm","y_cm","rotation","height_cm"}`（5 つとも要る）→ 置く・置き直す・向きや高さを変える
      - 200 `{"item": Item}`（graph の実物と同じ形）
      - 部屋が、実物と同じ場所のものでない・無い → 422（`fields.room_id`）。ケーブルの実物 → 422（`fields.room_id` に「ケーブルは置けません」）。中心が部屋の外 → 422（`fields.x_cm`）
    - `PUT /rooms/{id}/layout` 本文 `{"furniture":[{"id","x_cm","y_cm"}…],"items":[{"id","x_cm","y_cm"}…]}`（どちらのキーも要る。空の配列でよい）→ 200 `{"ok":true}`
      - その部屋の家具・その部屋に置かれた実物でない id、同じ id が 2 回、はみ出す位置 → 422 で、**何も書き換えない**（1 つでも誤りがあれば、全部を取り消す）
      - 家具と実物を合わせて 400 個まで
  - `PlaceCase::placeItem(array $cookies, int $itemId, int $roomId, array $over = []): array`（既定は 位置 (100, 100)、向き 0、高さ null）

- [ ] **Step 1: 失敗するテストを書く**
  - `PlacementInputTest`：向きに 45、`"90"`、360、-90、90.0（JSON の小数）→ 誤り。高さに -1、500.1、12.34、文字列 → 誤り。0、500、72.5、null は通る。
  - `PlacementEndpointTest`：置く → graph の実物に、部屋と位置と向きと高さが出る（高さ 72.5 が 72.5 のまま）。別の部屋へ置き直す。外す → 5 つが、null・null・null・0・null に戻る。ケーブルは 422。ほかの人の実物は 404。自分の、別の場所の部屋 → 422。ほかの人の部屋 → 422（404 と見分けがつかない文）。中心が (0, 0) と (幅, 奥行き) は通り、(幅 + 1, 0) は 422。キーが足りない、余計なキー → 422。置いた実物を結線図から消す → 行が消える。置いた実物の結線は、置く・外すで変わらない。
  - `RoomLayoutEndpointTest`：家具と実物を 1 回で動かす。別の部屋の家具の id、置いていない実物の id、ほかの人の実物の id、同じ id が 2 回、家具の右端が壁を越える、実物の中心が外 → 422 で、どの行も変わらない（正しい行も書き換わらない）。空の配列 2 つは 200。小数の位置は 422。
  - `RoomEndpointTest` に足す：実物の中心より狭く部屋を縮める → 422。部屋を消す → 実物の `room_id` が null になり、graph の実物の位置も null で返る。
  - `PlacementLockOrderTest`：2 つの書き込みで、最初の文が、場所の行の `FOR UPDATE`。
- [ ] **Step 2: 実装する**（graph は、`room_id` が NULL の実物の位置・高さを null、向きを 0 で返す。部屋を消した後の古い値を外へ出さない）
- [ ] **Step 3: 確かめる**（Task 3 と同じコマンド。`scripts/test.sh` も）
- [ ] **Step 4: Commit**（`feat(api): 実物を部屋に置く、部屋の中の位置を保存する`）

---

### Task 6: 画面：型と API、切り替え、部屋の一覧

**Files:**
- Modify: `web/src/places/types.ts`、`types.test.ts`、`api.ts`、`api.test.ts`、`web/src/test/places.ts`
- Create: `web/src/places/PlaceTabs.tsx`、`web/src/places/plan/PlanPage.tsx`、`plan/RoomForm.tsx`、`plan/RoomList.tsx`、それぞれの test
- Modify: `web/src/places/DiagramPage.tsx`、`web/src/app/routes.tsx`、CSS

**Interfaces:**
- Consumes: Task 3〜5 の API、`placeKeys`、`LoadBoundary`、`useBusy`、`useDialogFocus`
- Produces:
  - 型（`types.ts`）：`Room`、`Furniture`。`Item` に `room_id: number | null`、`plan_x_cm: number | null`、`plan_y_cm: number | null`、`rotation: 0 | 90 | 180 | 270`、`height_cm: number | null`。`GraphDefinition` に `width_cm`、`depth_cm`、`height_cm`。`Graph` に `rooms`、`furniture`
  - 送る型：`RoomInput = { name: string; width_cm: number; depth_cm: number }`、`NewFurniture = { name; x_cm; y_cm; width_cm; depth_cm }`、`FurnitureUpdate = { name; width_cm; depth_cm }`、`PlacementInput = { room_id: null } | { room_id: number; x_cm: number; y_cm: number; rotation: 0 | 90 | 180 | 270; height_cm: number | null }`、`RoomLayout = { furniture: { id; x_cm; y_cm }[]; items: { id; x_cm; y_cm }[] }`
  - 関数（`api.ts`）：`createRoom(placeId, input)`、`updateRoom(roomId, input)`、`deleteRoom(roomId)`、`createFurniture(roomId, input)`、`updateFurniture(id, input)`、`deleteFurniture(id)`、`placeItem(itemId, input)`、`saveRoomLayout(roomId, layout)`
  - 見本（`test/places.ts`）：`roomOf(over)`、`furnitureOf(over)`。`itemOf`・`graphOf` は、足したキーの既定の値（置いていない、空の配列）を持つ
  - `PlaceTabs({ placeId, current: 'diagram' | 'plan' })`：「結線図」「配置図」のリンク。いまのほうに `aria-current="page"`
  - 経路：`/places/:id/plan`、`/places/:id/plan/:roomId`（`DiagramPage` と同じく、`React.lazy` と `LoadBoundary`）
  - `PlanPage`：graph を、結線図と同じ `placeKeys.graph(id)` で取る。部屋が無ければ、作るフォームだけ。`:roomId` が無ければ、最初の部屋へ移る。部屋が見つからなければ「部屋が見つかりません」と、配置図の入口へのリンク。部屋の切り替え、作る、名前と大きさを変える、消す（確認つき）。図の場所には、この Task では「（配置図）」の仮の枠を置く（Task 7 が置き換える）

- [ ] **Step 1: 失敗するテストを書く**
  - `types.test.ts`：足したキーのある graph が通る。`rotation` が 45、`rooms` が無い → 通らない。
  - `api.test.ts`：8 つの関数の、メソッド、パス、本文。
  - `RoomForm`：名前が空、幅が 49、小数 → 送らずに、欄に文。サーバの 422 の `fields` を欄に出す（「中のものが、はみ出します」）。409 は「部屋は 20 個までです」。送信中は二重に送らない。
  - `PlanPage`：部屋が 0 → フォームだけ。2 つ → 切り替えのリンクが 2 つで、いまの部屋に `aria-current`。消すと、残った部屋へ移る（最後の 1 つなら、入口へ）。無い部屋の id → 「部屋が見つかりません」。場所が 404 → 「場所が見つかりません」。
  - `DiagramPage`：切り替えが出て、「結線図」に `aria-current`。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 画像を撮る**（部屋の一覧とフォーム。1280 と 390）
- [ ] **Step 4: 確かめる**

Run: `pnpm --dir web test`、`pnpm --dir web build`
Expected: すべて通る。最初の JavaScript が 118 kB 以下。`PlanPage` が、最初に読む分に入っていない。

- [ ] **Step 5: Commit**（`feat(web): 結線図と配置図の切り替え、部屋を作る、変える、消す`）

---

### Task 7: 画面：配置図を描く、動かす、長さの目安

**Files:**
- Create: `web/src/places/plan/planModel.ts`、`lengths.ts`、`Plan.tsx`、`RoomNode.tsx`、`FurnitureNode.tsx`、`PlanItemNode.tsx`、`PlanEdge.tsx`、`PlanList.tsx`、`usePlanSave.ts`、それぞれの test
- Modify: `web/src/places/plan/PlanPage.tsx`、`web/src/places/diagram/labels.ts`（文を足す）、CSS

**Interfaces:**
- Consumes: Task 6 の型と関数、`toDiagram`（2 ポートのケーブルを 1 本の線にまとめる決まり。同じ関数を使い、決まりを 2 か所に持たない）、`itemTitle`、`cableLabel`、`lengthLabel`、`useLayoutSave`（まとめて保存する作りを見本にする）
- Produces（`planModel.ts`。React に頼らない、ただの関数）:
  - `PX_PER_CM = 2`、`MARK_CM = 20`、`toPx(cm: number): number`、`toCm(px: number): number`（整数に丸める。`toCm(toPx(n)) === n`）
  - `footprint(item: Item, def: GraphDefinition): { shape: 'rect'; width_cm: number; depth_cm: number } | { shape: 'mark'; width_cm: 20; depth_cm: 20 }`（向きが 90・270 なら、幅と奥行きを入れ替えた値）
  - `furnitureUnder(x_cm: number, y_cm: number, furniture: Furniture[]): Furniture | null`（中心が中にある家具。重なっていれば、面積の小さいほう。同じなら id の大きいほう）
  - `carried(f: Furniture, items: Item[], all: Furniture[]): Item[]`（その家具に乗っている実物）
  - `clampToRoom(x_cm, y_cm, room: Room): { x_cm; y_cm }`
  - `toPlan(graph: Graph, roomId: number): { room: Room; furniture: Furniture[]; placed: PlacedItem[]; unplaced: PlanCandidate[]; links: PlanLink[]; elsewhere: ElsewhereLink[] }`
    - `PlacedItem = { item: Item; title: string; footprint; on: Furniture | null }`
    - `PlanCandidate = { item: Item; title: string; roomName: string | null }`（この部屋に置いていない機器とアダプタ。ほかの部屋にあるものは、その部屋の名前）
    - `PlanLink = { key: string; fromItemId: number; toItemId: number; label: string | null; distance_cm: number; length_cm: number | null; short: boolean }`（両端がこの部屋にある線。ケーブルをはさまない線は `label` と `length_cm` が null、`short` は false）
    - `ElsewhereLink = { key: string; itemId: number; label: string | null; otherTitle: string; otherRoomName: string | null }`（片方だけがこの部屋にある線）
- Produces（`lengths.ts`）:
  - `distanceCm(a: Item, b: Item): number`（中心どうし。両方の `height_cm` が null でないときだけ、高さの差を含める。小数 1 桁に丸める）
  - `isShort(length_cm: number | null, distance_cm: number): boolean`（長さが null なら false。`length < distance` のときだけ true）
  - `SHORT_TEXT = '足りないかもしれません'`
- Produces（画面）:
  - `Plan({ plan, onMove })`：部屋の枠（動かせない、選べない）、家具、実物、線。家具と実物は、部屋の中だけを動く。家具を動かすと、乗っている実物も同じだけ動く。線はつなげない、選べない。線は、両端の中心を結ぶ直線で、ラベルは「ケーブルの名前（2 m）／直線 1.4 m」。足りないかもしれない線は、赤い破線と「⚠ 足りないかもしれません」。全体を収めるボタン。「React Flow」の表示は残す
  - `usePlanSave(placeId, roomId)`：動いた家具と実物だけを、cm の整数で、`saveRoomLayout` に 1 回で送る。矢印キーは 500 ms まとめる。失敗したら、取り直して、「位置を保存できませんでした」
  - `PlanList({ plan })`：図の下の一覧。「置いてあるもの」（名前、位置、向き、高さ、乗っている家具）、「ケーブル」（両端、長さ、直線距離、足りないかもしれない旨）、「別の部屋へ」

- [ ] **Step 1: 失敗するテストを書く**
  - `planModel.test.ts`：`toCm(toPx(n)) === n`（0〜5000 の全部）。`footprint` の 4 つの向き、幅だけある定義は丸。`furnitureUnder`：縁の上は中、重なりは小さいほう、どれにも無ければ null。`carried`：乗っている実物だけ、床の実物と、重なった小さい家具に乗る実物は入らない。`toPlan`：ほかの部屋の実物が `placed` に入らず `unplaced` に部屋の名前つきで入る、ケーブルの実物はどこにも入らない、置いていない機器が `unplaced` に入る。
  - `lengths.test.ts` と `toPlan` の線：Review Focus 3 の 9 つの場合を、1 つずつ。(0,0) と (300,400) は 500。高さ 0 と 120 を足すと 514.2。長さ 500 で距離 500 は `short` が false、499.9 は true。
  - `Plan.test.tsx`：部屋・家具・実物の箱の数と名前。足りないかもしれない線に、文が出る。線が、Tab で止まらない。
  - `usePlanSave.test.ts`：家具を動かす → 家具と、乗っている実物の位置が、1 回の PUT に入る。床の実物は入らない。動かしていなければ、送らない。失敗 → 取り直しと、誤りの印。
  - `PlanList.test.tsx`：3 つの見出しと行の文。何も置いていない部屋では「まだ何も置いていません」。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 画像を撮る**（家具 2 つ、実物 4 つ、足りる線と足りない線のある部屋。1280 と 390、明るい色と暗い色）。画像を開いて、名前が読めること、線のラベルが箱に隠れないことを確かめ、報告に書く
- [ ] **Step 4: 確かめる**（Task 6 と同じコマンド）
- [ ] **Step 5: Commit**（`feat(web): 配置図を描く。位置を保存する。ケーブルの直線距離を出す`）

---

### Task 8: 画面：配置図を編集する

**Files:**
- Create: `web/src/places/plan/PlanEditor.tsx`、`FurnitureForm.tsx`、`UnplacedList.tsx`、`PlanPanel.tsx`、`usePlanActions.ts`、それぞれの test
- Modify: `web/src/places/plan/PlanPage.tsx`、`Plan.tsx`（選択）、CSS

**Interfaces:**
- Consumes: Task 6 の関数、Task 7 の `toPlan`・`Plan`・`usePlanSave`・`clampToRoom`、`useBusy`、`notices.ts`（知らせの出し方）、`a11y.ts`
- Produces:
  - `PlanEditor({ graph, plan })`：下の操作をまとめる
  - 家具を足す（名前、幅、奥行き。部屋の真ん中に置く。入らない大きさは、送らずに欄に文）、名前と大きさを変える、消す（確認つき。「上の実物は、その場所に残ります」）
  - 実物を置く：`UnplacedList` の「置く」。部屋の真ん中に、向き 0、高さなしで置く。ほかの部屋にある実物は「（部屋の名前）から移す」
  - 選んだ実物の `PlanPanel`：名前、定義の大きさ（幅 × 奥行き × 高さ。無ければ「大きさの登録がありません」と、定義を直す画面へのリンク）、「90 度回す」、床からの高さ（cm。空にできる）、「部屋から外す」（確認なし。実物は消えない旨を文で）、結線図へのリンク
  - 選んだ家具の `PlanPanel`：名前と大きさのフォーム、消す
  - どの操作も、成功したら graph を取り直す。404 は「見つかりませんでした。ほかの画面で消された可能性があります」と出して取り直す。部屋そのものが無くなっていたら、配置図の入口へ移る。422 の `fields` は欄に出す。知らない欄の 422 は、まとめの文を出す
  - 置いた・足したものが、見えている範囲に無ければ、全体を収め直す

- [ ] **Step 1: 失敗するテストを書く**
  - `FurnitureForm`：幅が 4、部屋より大きい、小数 → 送らない。サーバの「部屋の外に出ます」を出す。409 は「家具は 100 個までです」。
  - `UnplacedList`：置いていない実物と、ほかの部屋の実物が、見分けられる文で出る。ケーブルは出ない。押すと `placeItem` が、部屋の真ん中の位置で呼ばれる。全部置いてあれば「置けるものは、ありません」と、結線図へのリンク。
  - `PlanPanel`：「90 度回す」を 4 回で、向きが 90、180、270、0 の順に送られ、位置は変わらない。高さに 72.5 → 送る。501、-1、文字 → 送らずに文。空 → null を送る。「部屋から外す」→ `{ room_id: null }`。大きさの無い定義には、リンクが出る。
  - `PlanEditor`：家具を消す → 取り直し、選択が消える。別のタブで消された実物を回す（404）→ 文と取り直し。部屋が 404 → 入口へ。送信中にもう一度押しても、1 回しか送らない。
- [ ] **Step 2: 実装する**
- [ ] **Step 3: 画像を撮る**（家具のフォーム、実物を選んだパネル、置けるものの一覧。1280 と 390）。画像を開いて確かめ、報告に書く
- [ ] **Step 4: 確かめる**（Task 6 と同じコマンド）
- [ ] **Step 5: Commit**（`feat(web): 配置図で、家具を置く、実物を置く、回す、高さを入れる、外す`）

---

### Task 9: 通しの確認（Playwright）

**Files:**
- Create: `e2e/tests/plan.spec.ts`
- Modify: `e2e/tests/fixtures.ts`（部屋、家具、配置を API で作る補助）

**Interfaces:**
- Consumes: `diagram.spec.ts` の補助（`center` は、位置が止まるまで待ってから測る。同じやり方を使う。共通にするなら `fixtures.ts` へ移す）

- [ ] **Step 1: 通しの確認を書く**（desktop と mobile。固定の待ち時間を使わない）
  1. 場所を作る → 「配置図」へ → 部屋を作る（400 × 300）→ 家具を足す → 機器を 2 台置く → 読み込み直しても、同じ位置にある。
  2. 家具をドラッグする → 上の実物も動き、床の実物は動かない。読み込み直しても、そのまま。
  3. 結線図で、2 台を 2 m のケーブルでつなぐ → 配置図に線が出て、ラベルに長さと直線距離がある。片方を遠くへ動かす（API で 250 cm 離す）→ 「足りないかもしれません」が、線と一覧に出る。高さを入れると、距離が変わる。
  4. 実物を回す → 箱の幅と高さが入れ替わり、中心は変わらない。
  5. 部屋を消す → 実物は結線図に残り、結線も残る。新しい部屋では、置けるものの一覧に出る。
  6. もう 1 人の利用者が、部屋の id を使って、位置の保存・家具の追加・配置を送る → 404 か 422 で、1 人目の内容は変わらない。部屋の URL を開くと「場所が見つかりません」。
  7. 最初の読み込みに、図のライブラリも、配置図のコードも入らない（desktop だけ）。
  8. 幅 390 のタッチで、実物を置き、「90 度回す」を押せる（mobile だけ）。
- [ ] **Step 2: 確かめる**

Run: `scripts/test.sh` を 3 回、`scripts/rehearse-deploy.sh`。新しい spec は `--repeat-each=5 --workers=1` でも
Expected: すべて exit 0。テスト用の利用者（`e2e-`）が残らない。

- [ ] **Step 3: Commit**（`test(e2e): 部屋と配置図の通しの確認`）

---

### Task 10: 確認用の環境へ出し、記録を書く（利用者と）

- [ ] **Step 1:** ブランチ全体の見直しと、その直し（進め方の決まりのとおり）。進行役が、最後の HEAD で `scripts/test.sh` を自分で実行する。
- [ ] **Step 2:** push の前に、実名がファイル・履歴・コミットの文に無いことを確かめる。**利用者の承認を得てから** `feat/floor-plan` を push し、GitHub Actions（PHP 8.3、8.4、8.5、web、deploy-tool、dist）の結果を確かめる。
- [ ] **Step 3:** **利用者の承認を得てから** `scripts/deploy.sh staging`。`0010`〜`0012` が適用されたこと、デプロイ後の確認が通ることを見る。
- [ ] **Step 4:** 利用者がブラウザで確かめる（PC とスマホ）：部屋を作る、家具と実物を置く、動かす（指でのドラッグを含む）、回す、高さ、足りないかもしれない線、部屋を消す。結線図の、横に 3 台並べた線と、端子のタップ。図の倍率（1 cm = 2 px）が見やすいか。
- [ ] **Step 5:** 設計書 9.3 に実測を足す。`docs/journal/06-floor-plan.md` と `articles/06-floor-plan.md`（Git 管理外。【 】は利用者が書き足す）を書く。
- [ ] **Step 6:** **利用者の指示を受けてから**、main にマージして push する。**本番には出さない。**

## この計画の後

- 区切り 7：PWA、通信がないときの表示、公開リンク。スマホの画面の見直し（つなぎ方を選ぶ画面で図が押し出される、全体を収めたときの字の大きさ）。
- 区切り 8：運用（バックアップ、監視、回数制限、報告、同時の操作のエラーを「混み合っています」にする）、小さな指摘のまとめ、本番へのデプロイ、ライトのお試し契約。
