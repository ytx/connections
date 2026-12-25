# 図の単位と、画面の構成（区切り 7）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1 つの場所に結線図を何枚でも作れるようにし、結線図と配置図を「図を画面いっぱい、左側のパネルにタブ」の構成に作り替える。線を種類で絞って見られるようにし、家具を 90 度ずつ回せるようにする。

**Architecture:** `diagrams` と `diagram_items`（図と実物の組と、その図での位置）の 2 つのテーブルを足し、`items` が持っていた結線図での位置を移す。実物と結線は、これまでどおり場所のもの。サーバは、先に新しい形を足し（Task 1、2）、画面が新しい形へ移った後で（Task 3〜5）、古い列と経路を消す（Task 6）。こうして、どの Task の終わりでも `scripts/test.sh` が通る。画面は、結線図と配置図が共有する 1 つの骨組み（上の帯、左のパネル、図）に載せ替える。種類で絞る処理と、家具を回す計算は、画面の 1 か所に持つ。

**Tech Stack:** 区切り 6 と同じ（PHP 8.3〜8.5、MySQL 8.4、React 19 + TypeScript + Vite、React Router、TanStack Query、`zod/mini`、`@xyflow/react` 13、Vitest、PHPUnit 12、Playwright）。ライブラリは増やさない。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`（5.1 言葉、5.6 結線図、5.7 配置図、5.12 図の画面の構成、6.6 データ（ロックの順を含む）、7 章）

**ブランチ:** `feat/diagrams-and-layout`

## 設計書に無い細部と、私の判断

設計書の 5.6、5.7、5.12 節は、利用者が承認した（2026-12-25。パネルは左側）。次は、計画で決めた細部。Task 1 の最初の手順で、設計書の該当の節に「私の判断」として書き足す。

- **図に載っているかは、`diagram_items` の行があるかで決める。** ケーブルも行を持てる。2 ポートで両端がつながったケーブルは、行があってもなくても、両端の相手の箱がその図に載っていれば、1 本の線として描く。箱として描くケーブル（片方だけつながっている、など）は、行がある図にだけ出る。
- **線の相手がこの図に無いとき**の印（設計書 5.6）は、その端子の横に、短い線と相手の名前を出す。相手とは、線の反対側の箱（機器かアダプタ。線になるケーブルをはさんでいれば、その先）。箱として描くケーブルの行がこの図に無いときは、そのケーブルが相手。印を選ぶと、左のパネルの「選択」に、「この図に載せる」と、相手が載っている図へのリンクが出る。
- **図ごとの位置の保存**は `PUT /diagrams/{id}/layout`。本文は `{"items":[{"id":1,"x":0,"y":0}]}`（いまの場所ごとの保存と同じ形）。その図に載っていない実物の id が 1 つでもあれば、422 で全部を取り消す。
- **図に載せる**は `POST /diagrams/{id}/items`、本文は `{"items":[{"id":1,"x":0,"y":0}]}`（1〜300 件）。すでに載っているものは、位置を変えずに、そのまま通す（部屋からまとめて載せるとき、重なりを気にしなくてよいように）。別の場所の実物、ほかの人の実物は、422（`fields.items`）で全部を取り消す。**外す**は `DELETE /diagrams/{id}/items/{itemId}`。載っていなければ 404。
- **実物を作る** `POST /places/{id}/items` と、**ケーブルをはさんでつなぐ** `POST /places/{id}/connections`（`via` に `definition_id` があるとき）は、本文の一番上に `diagram_id` を取り、作った実物を、その図に載せる。Task 2 では任意（無ければ、これまでどおり）。Task 6 で必須にする。別の場所の図、ほかの人の図は、422（`fields.diagram_id`）。
- **図の名前**は 1〜60 文字（部屋の名前と同じ決まり。`NameInput` を使う）。同じ名前が 2 つあってもよい。
- **上限**は 1 つの場所に 20 枚。超えると 409 `TOO_MANY`。
- **場所を作ると、同じトランザクションで「全体」という図を作る。**
- **データを移す SQL**：場所ごとに「全体」の図を作り、その場所のすべての実物を、いまの位置で載せる（ケーブルも）。時刻は、場所の行の時刻を写す（SQL に `NOW()` を書かない）。
- **`/places/:id`** は、最初の図（id の小さい順）へ移る。図が 1 枚も無ければ、図の無い状態の画面（「管理」のタブで、図を作る）を出す。
- **種類で絞る**の URL は、検索の部分の `?only=usb`。値は `usb`、`video`、`network`、`power`、`audio`、`other`。無いとき、知らない値のときは、すべて。結線図と配置図を行き来しても、引き継ぐ。
  - 形と仲間の対応（画面の 1 か所。`web/src/places/families.ts`）：
    - `usb`：`usb-a`、`usb-b`、`usb-c`、`usb-micro-b`、`usb-mini-b`、`lightning`
    - `video`：`hdmi`、`hdmi-mini`、`hdmi-micro`、`displayport`、`mini-displayport`、`dvi`、`vga`
    - `network`：`rj45`、`rj11`、`sfp`
    - `power`：`ac`、`iec-c13-c14`、`iec-c5-c6`、`iec-c7-c8`、`dc-barrel`
    - `audio`：`audio-3.5mm`、`audio-6.35mm`、`rca`、`optical`、`xlr`、`speaker`
    - `other`：`coax-f`、`other`、一覧に無い形
  - 線の仲間は、線の両端（図の 1 本の線の両端。ケーブルの端子ではなく、相手の箱の端子）の形の仲間。両端で違えば、両方に入る。
  - 絞っているとき、その仲間の端子を 1 つも持たない箱と、家具は、薄く描く（不透明度を下げる。押せる）。端子も、その仲間でないものは薄く描く。絞っている間も、つなぐ操作はできる。
- **家具を回す**計算は、画面で行い（「家具の上にある」の判定が画面にあるため。設計書 5.7）、`PUT /rooms/{id}/layout` を広げて 1 回で送る。
  - `furniture` の要素に、任意の `width_cm`、`depth_cm`（両方か、両方なし）。`items` の要素に、任意の `rotation`。どれも、いまの検査（大きさの範囲、はみ出し、向きは 0/90/180/270）を通す。1 つでも誤りなら、全部を取り消す。
  - 時計回りに 90 度。家具（左上 `(fx, fy)`、大きさ `w × d`）は、新しい大きさが `d × w`、新しい左上が `(fx + trunc((w − d) / 2), fy + trunc((d − w) / 2))`（`trunc` は 0 に向かう切り捨て。4 回で元に戻る）。
  - 上の実物（中心 `(ix, iy)`）は、`u = ix − fx`、`v = iy − fy` として、新しい中心が `(fx' + d − v, fy' + u)`、向きが `(rotation + 90) % 360`。
  - はみ出して 422 のときは、「回すと、部屋の外に出ます」と出し、図は元のまま。
- **左のパネル**（設計書 5.12）
  - 幅は 360 px。たたむボタンは、パネルの下の端。たたんだ状態は、`localStorage` に覚える（キー `cx.panel`。値は `open` か `closed`）。
  - 幅 768 px 未満では、下から引き出す形。閉じているときは、タブの帯だけが下に見える（高さ 48 px）。開くと、画面の高さの 6 割。図は、その後ろに残る。
  - 何かを選ぶと、「選択」のタブに切り替わる（たたんであれば、開く）。選択を外しても、タブは変えない。
  - タブは、`role="tablist"` と矢印キーでの移動。タブの中身は、選ばれたものだけを描く。
- **上の帯**：左から、場所の一覧へ戻るリンク、場所の名前、「結線図」の選び（`<select>`。図の名前）、「配置図」の選び（部屋の名前）、「絞る」の選び。いま見ているほう（結線図か配置図）の選びに、印（`aria-current`）を付ける。もう一方を選ぶと、そちらへ移る。図や部屋が 1 つも無いほうの選びは、「（なし）」と出し、選ぶと、そちらの「管理」のタブが開いた画面へ移る。
  - 図の画面では、アプリ全体の見出し（アプリの名前、定義・探す・アカウントへのリンク）を、帯の右の端のメニュー 1 つにまとめる。図の画面でない所の見出しは、変えない。
- **この区切りで直す、持ち越しの点**
  - つなぎ方を選ぶ画面が開くと、図が下へ押し出される（区切り 5 から）。「選択」のタブへ移すことで直す（Task 3）。
  - 部屋が別のタブで消されていたときの扱いが、操作によって違う（区切り 6 の M-3）。パネルへ移すときに、1 つの道にそろえる（Task 4）。
  - 開発用のサーバ（StrictMode）で、結線図の最初の収めが動かない（`useDiagramView.ts` の `started`）。Task 3 で直す。
  - 部屋の大きさを変えた後、図を収め直さない（区切り 6 の M-4）。Task 4 で直す。
- **この区切りでは入れないもの**
  - 汎用の定義、ケーブルの自動の選択、ポートの名前と製品名を任意に、向きの言葉（区切り 8）。
  - 公開リンク、通信がないときの表示（区切り 9）。
  - 図を別の場所へ写す、図を複製する、図の並べ替え。
  - パネルの幅を変える操作。
  - `.superpowers/sdd/carried/` にある、そのほかの持ち越し（区切り 9、10。古い文書の「区切り 7」「区切り 8」は、いまの 9 と 10）。
- **本番へのデプロイは、行わない**（最後の区切りでまとめて行う。利用者の決定）。

## Global Constraints

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron を使わない（この計画では 0 個）。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。PHP の設定を `.htaccess` や php.ini に書かない。JSON は `Response` が作る（`json_encode` を直接、応答に使わない）。
- Composer で入れる実行時のライブラリは `firebase/php-jwt` の 1 個だけ。画面のライブラリも増やさない。
- API の認証に `Authorization` ヘッダを使わない。ログインは Cookie（`AuthController::requireUser`）。
- テーブルの変更は、`api/migrations/` の番号付きの SQL。1 ファイルに 1 文。名前は `^\d{4}_[a-z0-9_]+\.sql$`。型と文字コードの書き方は、`0010`、`0011` に合わせる。この計画の番号は `0013`〜`0017`。
- SQL は、すべてプレースホルダ。時刻は、注入した時計（UTC）から渡す。アプリのコードで `NOW()` を使わない。
- 応答の誤りの形は `{"error":{"code":"…","message":"…"}}`。入力の誤りは 422 `VALIDATION` で、`error.fields`（欄の名前 → 日本語の文）を足す。一番上の段の余計なキーは 422。
- 消す操作と、位置の保存の応答は **200 `{"ok":true}`**。
- **ほかの人の場所、結線図、部屋、家具、実物は、読むことも書くこともできない。あることも教えない（404 `NOT_FOUND`）。** 本文の中の id（`diagram_id`、`items[].id`）が、ほかの人のものや別の場所のもののときは、無い id と同じ 422。
- **ロックの順は、設計書 6.6 のとおり。** 場所の中の書き込み（結線図の書き込みも）は、トランザクションの最初の文で、場所の行を `FOR UPDATE` で押さえる。場所の id が要求に無いとき（`/diagrams/{id}` など）は、トランザクションの前に読んでおき、ロックの後で、対象がまだその場所のものかを確かめる。判断に使う読み（数、載っているか、持ち主）は、ロックの後に置く。
- 図・部屋・家具・実物の名前、位置、定義の内容、メールアドレスを、ログに書かない。
- WAF を無効にしない。除外の規則を足さない。
- 秘密の値、実際のドメイン名、ホスト名、アカウント名、メールアドレス、Google のクライアント ID を、リポジトリのファイルに書かない。例には `connections.example.com` と `user@example.com` を使う。
- 最初に読み込む JavaScript は、gzip 後で 118 kB 以下（いまは 116.3 kB）。図の画面の骨組みも、図と同じく、開いたときにだけ読み込む分に入れる。
- 画面の文は日本語。操作は、キーボードでもできる。送信中のボタンは `aria-disabled`、二重の送信は `useBusy`。保存（mutation）は、自動で送り直さない。
- 図の内容を文字で読む一覧と、キーボードだけでの操作（選ぶ、つなぐ、外す、置く、動かす）は、パネルへ移した後も、できることを減らさない。
- **どの Task も、`scripts/test.sh` が通って終わる。** 画面を載せ替える Task は、既存のブラウザでの通しの確認（`e2e/tests/*.spec.ts`）を、新しい構成に合わせて直す。確かめる内容は、減らさない。直した点を、報告に書く。
- e2e は、固定の待ち時間を使わない。図の中の位置は、最初の収めが済んだ印（`data-fitted`）と、位置が止まるのを待ってから測る（`e2e/tests/flow.ts`）。
- 見た目を変えた Task は、幅 1280 と 390 の画像（明るい配色と暗い配色）を撮り、報告に場所を書く。報告に見た目を書くときは、画像を開いて確かめてから書く。
- 処理のかたまりを丸写しにしない。結線図と配置図で同じことをする所は、1 つの部品にする。循環の import を作らない。
- コミットは `feat/diagrams-and-layout` に行う。main へのマージと push、確認用の環境へのデプロイは、利用者の指示を受けてから。

## Review Focus

1. **ほかの人のもの、別の場所のものに届く道**：ほかの人の図の名前の変更と削除、ほかの人の図へ自分の実物を載せる、自分の図へほかの人の実物や別の場所の実物を載せる、位置の保存に載っていない実物の id を混ぜる、実物を作るときに別の場所の `diagram_id` を渡す。どれも 404 か 422 で、何も書き換えない。→ Task 1、2
2. **データを移す SQL と、古い列を消す SQL**：実物が 0 個の場所、ケーブルだけの場所、実物が上限（300 個）の場所でも、すべての実物が「全体」に、同じ位置で載る。2 回適用されない。移した後の位置が、移す前と 1 つもずれない。古い列を消した後、どの経路も 500 にならない。→ Task 1、6
3. **図から外す、図を消す、実物を消す、の取り違え**：図から外しても、実物、結線、配置図での位置は残る。図を消しても、実物と結線は残る。実物を消すと、すべての図から消える。最後の図を消しても、場所は開ける。どの図にも載っていない実物を、また載せられる。→ Task 2、5
4. **同じ線が、図によって違って見える場合**：両端が載っている（線）、片方だけ載っている（相手の名前の印）、どちらも載っていない（出ない）、ケーブルの行だけがある（箱は出ない。線にもならない）、箱として描くケーブルの行が無い（相手の印）。ある図でつなぐ・外す・ケーブルを替えると、ほかの図を開いたときにも、そのとおりになっている。→ Task 5
5. **パネルへ移した後の、キーボードと小さい画面**：タブの移動、選ぶとタブが切り替わる、たたんだ状態から選ぶ、幅 390 で下から引き出す、引き出した状態で図の箱を押せる、入力の途中でタブを替えても入力が消えない（か、消えることを先に知らせる）、取り直しの後に選択が残る。→ Task 3、4

---

### Task 1: 結線図のテーブルと、作る・変える・消す

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（上の「設計書に無い細部と、私の判断」を、5.6、5.7、5.12、6.6 に書き足す）
- Create: `api/migrations/0013_create_diagrams.sql`、`0014_create_diagram_items.sql`、`0015_seed_diagrams.sql`、`0016_seed_diagram_items.sql`
- Create: `api/src/Places/Diagrams.php`、`DiagramController.php`、`TooManyDiagrams.php`
- Modify: `api/src/Places/Places.php`（`create` が「全体」を作る）、`Graph.php`、`api/src/Kernel.php`
- Test: `api/tests/Places/DiagramEndpointTest.php`、`DiagramMigrationTest.php`、既存の `PlaceCase`（補助 `diagram()` を足す）

**Interfaces:**
- Produces:
  - テーブル `diagrams (id, place_id → places ON DELETE CASCADE, name VARCHAR(60), created_at, updated_at)`、`diagram_items (diagram_id → diagrams CASCADE, item_id → items CASCADE, x INT, y INT, PRIMARY KEY (diagram_id, item_id), KEY (item_id))`
  - `POST /places/{id}/diagrams` `{"name"}` → 201 `{"id","name"}`／`PUT /diagrams/{id}` `{"name"}` → 200 `{"id","name"}`／`DELETE /diagrams/{id}` → 200 `{"ok":true}`
  - `GET /places/{id}/graph` に `diagrams: [{"id","name"}]`（id の順）と `diagram_items: [{"diagram_id","item_id","x","y"}]`（diagram_id、item_id の順）を足す。実物の `x`、`y` は、Task 6 まで残す
  - `Diagrams::placeIdOf(int $diagramId): ?int`、`Diagrams::inLockedPlace(int $diagramId, int $placeId): bool`、`Diagrams::DEFAULT_NAME = '全体'`、`Diagrams::MAX_PER_PLACE = 20`
  - テスト補助 `PlaceCase::diagram(int $placeId, string $name = '図'): int`

- [ ] **Step 1: 設計書に、計画で決めた細部を書き足す**（文書だけ。コミットを分ける：`docs: 区切り 7 の細部を設計書に書く`）
- [ ] **Step 2: 失敗するテストを書く**
  - `DiagramMigrationTest`：`0012` まで適用した DB に、場所 3 つ（実物 0 個／機器 2 とケーブル 1／実物 1 個）を直接入れ、`0013`〜`0016` を適用する。場所ごとに図が 1 枚で名前が「全体」、時刻が場所の時刻、`diagram_items` が実物の数だけあり、`x`、`y` が `items.diagram_x`、`diagram_y` と同じ。もう一度 migrate しても、何も増えない。
  - `DiagramEndpointTest`：作る（201、graph に出る）。名前が空・61 文字・余計なキー（422）。21 枚目（409 `TOO_MANY`）。変える。消す（`diagram_items` も消え、実物と結線は残る）。最後の 1 枚を消せる。ほかの人の場所へ作る・ほかの人の図を変える・消す（404。何も変わらない）。無い id（404）。ログインなし（401）。場所を作ると「全体」が 1 枚ある。場所を消すと、図も消える。
  - ロックの順：`RecordingPdo` で、作る・変える・消すの最初の文が、場所の行の `FOR UPDATE` であること（`RoomEndpointTest` と同じ形）。
- [ ] **Step 3: 失敗を確かめる**　`docker compose --env-file .env.dev exec -T api sh -c 'cd /app && vendor/bin/phpunit --filter Diagram'`　Expected: FAIL（テーブルと経路が無い）
- [ ] **Step 4: SQL を 4 つ書く。** `0015` は `INSERT INTO diagrams (place_id, name, created_at, updated_at) SELECT id, '全体', created_at, updated_at FROM places`。`0016` は `INSERT INTO diagram_items (diagram_id, item_id, x, y) SELECT d.id, i.id, i.diagram_x, i.diagram_y FROM items i JOIN diagrams d ON d.place_id = i.place_id`。
- [ ] **Step 5: `Diagrams`、`DiagramController` を書き、`Places::create`、`Graph`、`Kernel` をつなぐ。** 形は `Rooms`、`RoomController` に合わせる（場所の id をトランザクションの前に読む → 場所の行を `FOR UPDATE` → 読み直す）。
- [ ] **Step 6: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0　`scripts/rehearse-deploy.sh`　Expected: 「稽古: 成功」（`0013`〜`0016` が 1 回目に適用され、2 回目に適用されない）
- [ ] **Step 7: Commit**　`feat(api): 結線図のテーブル、結線図を作る、変える、消す`

### Task 2: 図に載せる、外す、図ごとの位置

**Files:**
- Create: `api/src/Places/DiagramItems.php`、`DiagramItemController.php`、`DiagramItemInput.php`
- Modify: `api/src/Places/ItemController.php`、`ItemInput.php`、`Items.php`、`ConnectionController.php`、`Connections.php`、`api/src/Kernel.php`
- Test: `api/tests/Places/DiagramItemEndpointTest.php`、既存の `ItemEndpointTest`、`ConnectionEndpointTest` に足す

**Interfaces:**
- Consumes: Task 1 の `Diagrams::placeIdOf`、`inLockedPlace`
- Produces:
  - `POST /diagrams/{id}/items` `{"items":[{"id","x","y"}]}` → 200 `{"ok":true}`／`DELETE /diagrams/{id}/items/{itemId}` → 200 `{"ok":true}`／`PUT /diagrams/{id}/layout` `{"items":[{"id","x","y"}]}` → 200 `{"ok":true}`
  - `POST /places/{id}/items` と `POST /places/{id}/connections` の本文に、任意の `diagram_id`。あれば、作った実物（はさんだケーブル）を、その図に、本文の `x`、`y` で載せる。無ければ、どの図にも載せない
  - これまでの `PUT /places/{id}/layout` と、実物の `x`、`y` は、Task 6 まで、これまでどおり動く（`items.diagram_x`、`diagram_y` を読み書きする）。新しい経路は `diagram_items` だけを書く
  - `DiagramItems::add(int $diagramId, int $ownerId, array $items): void`（`InvalidPlacement` と同じ形の例外で 422）、`remove`、`layout`、`DiagramItems::addInLockedPlace(int $diagramId, int $placeId, int $itemId, int $x, int $y): void`
  - テスト補助 `PlaceCase::onDiagram(int $diagramId, int $itemId, int $x = 0, int $y = 0): void`

- [ ] **Step 1: 失敗するテストを書く**
  - 載せる：1 件、複数、すでに載っているもの（200。位置は変わらない）、同じ id が本文に 2 回（422）、0 件・301 件（422）、座標が範囲の外・小数・文字（422）、別の場所の実物・ほかの人の実物・無い id（422 `fields.items`。1 件も載らない）、ほかの人の図（404）。ケーブルも載せられる。
  - 外す：載っているもの（200。実物、結線、`room_id` と配置図での位置は残る）、載っていないもの（404）、ほかの人の図（404）。
  - 位置：載っている実物の位置が変わる。載っていない id を 1 つ混ぜる（422。1 件も変わらない）。同じ実物が 2 枚の図に載っているとき、片方の位置だけが変わる。実物の `updated_at` は変わらない。
  - 実物を作る：`diagram_id` あり（その図に載る）、なし（どの図にも載らない）、別の場所の図・ほかの人の図・無い図（422 `fields.diagram_id`。実物は作られない）。
  - ケーブルをはさむ：`diagram_id` あり（はさんだ新しいケーブルが、その図に載る）。`via.item_id`（持っているケーブル）のときは、`diagram_id` があっても、載せる行を足さない。
  - 実物を消すと、`diagram_items` の行も消える。
  - ロックの順：3 つの新しい経路の最初の文が、場所の行の `FOR UPDATE`。
- [ ] **Step 2: 失敗を確かめる**　`…/phpunit --filter 'DiagramItem|ItemEndpoint|ConnectionEndpoint'`　Expected: FAIL
- [ ] **Step 3: 実装する。** 載せる SQL は `INSERT … ON DUPLICATE KEY UPDATE diagram_id = diagram_id`（位置を変えない）。実物が同じ場所のものかは、ロックの後に、件数で確かめる（`Placement::layout` と同じ形）。
- [ ] **Step 4: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0
- [ ] **Step 5: Commit**　`feat(api): 結線図に実物を載せる、外す、図ごとに位置を保存する`

### Task 3: 図の画面の骨組みと、結線図の載せ替え

**Files:**
- Create: `web/src/places/workspace/Workspace.tsx`（上の帯、左のパネル、図の枠）、`TopBar.tsx`、`SidePanel.tsx`、`usePanel.ts`（開閉とタブ。`localStorage`）、`workspace.css`（か、`index.css` に足す。既存の書き方に合わせる）
- Create: `web/src/places/diagram/DiagramSelectionTab.tsx`、`DiagramListTab.tsx`、`DiagramAddTab.tsx`
- Modify: `web/src/places/DiagramPage.tsx`、`diagram/Editor.tsx`、`SelectionPanel.tsx`、`ConnectDialog.tsx`、`CableChooser.tsx`、`AddItemDialog.tsx`、`ItemForm.tsx`、`ConnectionList.tsx`、`useDiagramView.ts`、`web/src/App.tsx`（図の画面では、全体の見出しを出さない）、`web/src/app/routes.tsx`
- Delete: `web/src/places/diagram/useDialogFocus.ts`（使う所が無くなれば）
- Test: `web/src/places/workspace/*.test.tsx`、既存の `diagram/*.test.tsx`、`e2e/tests/diagram.spec.ts`、`places.spec.ts`、`flow.ts`

**Interfaces:**
- Produces:
  - `Workspace({ placeId, placeName, current: 'diagram' | 'plan', tabs: PanelTab[], tab, onTab, notice?, children })`。`PanelTab = { id: 'selection' | 'list' | 'add' | 'manage'; label: string; content: ReactNode }`。`children` が図
  - `usePanel(): { open: boolean; setOpen; tab: PanelTabId; setTab; reveal(tab: PanelTabId): void }`（`reveal` は、タブを切り替えて、たたんであれば開く）
  - パネルのタブは `role="tablist"`、名前は「選択」「一覧」「足す」「管理」。パネルは `role="complementary"`、名前は「パネル」。たたむボタンの名前は「パネルをたたむ」／「パネルを開く」
  - 上の帯は `role="navigation"`、名前は「場所」。この Task では、結線図の選びは出さない（Task 5）。配置図への移動は、これまでの `PlaceTabs` のリンクを、帯の中に置く
  - e2e の補助 `openTab(page, name)`（`flow.ts`）

- [ ] **Step 1: 失敗するテストを書く**
  - `usePanel`：`reveal` がタブを替えて開く。開閉が `localStorage` に残る。壊れた値は「開いている」として読む。
  - `SidePanel`：タブの矢印キーでの移動、選ばれたタブの中身だけが描かれる、たたむと中身が描かれない、幅 767 では下から引き出す形の class になる（`matchMedia` を差し替える）。
  - `Editor`：箱を選ぶと「選択」のタブに実物のフォームが出る。端子から端子へ線を引くと、「選択」のタブに、つなぎ方を選ぶ内容（直接か、ケーブルをはさむか）が出て、図の上や下に何も差し込まれない。取り消すと、つなぐ前に戻る。何も選んでいないときの「選択」は、「図の中の箱か線を選んでください」。「一覧」に、これまでの文字の一覧。「足す」に、定義から実物を作るフォーム。
  - 入力の途中（実物の名前を書き換えた、など）でタブを替えて戻ると、入力が残っている。
  - `useDiagramView`：StrictMode の下（効果が 2 回走る）でも、最初の収めが 1 回行われ、`data-fitted` が付く。
- [ ] **Step 2: 失敗を確かめる**　`pnpm --dir web exec vitest run src/places`　Expected: FAIL
- [ ] **Step 3: 骨組みを書き、結線図を載せ替える。**
  - 図の枠は、帯とパネルを除いた残りの全部（`100dvh` から帯の高さを引く）。ページ全体は、縦にも横にも、スクロールしない。
  - つなぎ方を選ぶ内容、実物を足す内容は、ダイアログではなく、タブの中身にする。これまでの部品の中身（フォーム、検査、送信）は、そのまま使う。
  - タブを替えても入力が消えないように、開いているフォームの状態は、タブの外（`Editor`）か、描いたまま隠す形で持つ。どちらにしたかを、報告に書く。
- [ ] **Step 4: 既存の e2e を、新しい構成に合わせて直す。** 一覧やフォームを探す所に、タブを開く手順を足す。確かめる内容は、減らさない。「つなぎ方を選ぶ内容が出ても、図の位置と大きさが変わらない」を 1 件足す（desktop と mobile）。
- [ ] **Step 5: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0。`pnpm --dir web build` の出力で、最初の JavaScript が 118 kB 以下
- [ ] **Step 6: 画像を撮る**（1280 と 390、明・暗：何も選んでいない、箱を選んだ、つなぎ方を選んでいる、パネルをたたんだ、390 で引き出した・閉じた）。開いて確かめ、報告に場所を書く
- [ ] **Step 7: Commit**　`feat(web): 図を画面いっぱいにし、一覧と操作を左のパネルのタブにまとめる（結線図）`

### Task 4: 配置図の載せ替え

**Files:**
- Create: `web/src/places/plan/PlanSelectionTab.tsx`、`PlanListTab.tsx`、`PlanAddTab.tsx`、`PlanManageTab.tsx`
- Modify: `web/src/places/plan/PlanPage.tsx`、`PlanEditor.tsx`、`PlanPanel.tsx`、`PlanList.tsx`、`UnplacedList.tsx`、`FurnitureForm.tsx`、`RoomList.tsx`、`RoomForm.tsx`、`usePlanActions.ts`、`usePlanSave.ts`、`Plan.tsx`、`web/src/places/workspace/TopBar.tsx`
- Delete: `web/src/places/PlaceTabs.tsx`（帯に置き換わる）
- Test: 既存の `plan/*.test.tsx`、`e2e/tests/plan.spec.ts`

**Interfaces:**
- Consumes: Task 3 の `Workspace`、`usePanel`、`openTab`
- Produces:
  - 上の帯に、「配置図」の選び（部屋の名前の `<select>`。名前は「配置図」）と、「結線図」へのリンク。部屋が無いときは「（なし）」
  - 配置図のタブ：「選択」（選んだ家具・実物。何も選んでいないときは、部屋の名前と大きさ）、「一覧」（置いてあるもの、線と距離、別の部屋へ）、「足す」（家具を足す、置けるもの）、「管理」（部屋を作る、名前と大きさを変える、消す）
  - `usePlanActions` の `recheck`（部屋が消されていたら、理由の文を持って入口へ移る）を、位置の保存（`usePlanSave`）と、部屋を変える・消す操作（`RoomList`）も使う

- [ ] **Step 1: 失敗するテストを書く**
  - 4 つのタブの中身（上のとおり）。家具・実物を選ぶと「選択」に切り替わる。「足す」から置くと、置いたものが選ばれて「選択」に切り替わる。
  - 部屋が 1 つも無い場所：図の枠に「部屋がありません」と出て、「管理」のタブが開いている。
  - 部屋が別のタブで消されていたとき、位置の保存（ドラッグの後）、部屋の名前を変える、部屋を消す、のどれでも、入口へ移り、「部屋が見つかりません。ほかの画面で消された可能性があります」が出る（3 件）。
  - 部屋の大きさを変えて保存すると、図が全体を収め直す。
- [ ] **Step 2: 失敗を確かめる**　`pnpm --dir web exec vitest run src/places/plan`　Expected: FAIL
- [ ] **Step 3: 配置図を載せ替える。** 結線図と同じことをする所（選ぶとタブが切り替わる、何も選んでいないときの文、一覧の行を選ぶと図でも選ばれる）は、Task 3 の部品を使う。同じ処理を書き写さない。
- [ ] **Step 4: 既存の e2e を直す**（`plan.spec.ts`。確かめる内容は減らさない）
- [ ] **Step 5: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0
- [ ] **Step 6: 画像を撮る**（1280 と 390、明・暗：何も選んでいない、家具を選んだ、実物を選んだ、「足す」、「管理」、部屋が無い）。開いて確かめる
- [ ] **Step 7: Commit**　`feat(web): 配置図も、図を画面いっぱいにし、左のパネルのタブにまとめる`

### Task 5: 結線図を何枚でも（画面）

**Files:**
- Create: `web/src/places/diagram/DiagramManageTab.tsx`、`OnOtherDiagram.tsx`（相手がこの図に無いときの印と、「選択」の中身）、`diagramApi.ts`（図を作る・変える・消す、載せる・外す、位置の保存）、`paths.ts`（`diagramPath(placeId, diagramId)`）
- Modify: `web/src/places/types.ts`、`api.ts`、`keys.ts`、`useLayoutSave.ts`、`DiagramPage.tsx`、`diagram/model.ts`、`Editor.tsx`、`DiagramAddTab.tsx`、`DiagramSelectionTab.tsx`、`DiagramListTab.tsx`、`ItemNode.tsx`、`useDiagramActions.ts`、`workspace/TopBar.tsx`、`web/src/app/routes.tsx`
- Test: `web/src/places/diagram/model.test.ts` ほか、`e2e/tests/fixtures.ts`（`createDiagram`、`addToDiagram`）

**Interfaces:**
- Consumes: Task 1、2 の API。Task 3、4 の骨組み
- Produces:
  - 経路 `/places/:id/diagrams/:diagramId`。`/places/:id` は、最初の図へ移る（`replace`）。図が無ければ、図の無い状態の画面
  - `toDiagram(graph: Graph, diagramId: number): { boxes: Box[]; lines: Line[]; stubs: Stub[] }`。`Stub = { key: string; itemId: number; portId: number; other: { itemId: number; title: string; diagramIds: number[] } }`。箱の位置は、`graph.diagram_items` から取る
  - 上の帯の「結線図」の選び（`<select>`。名前は「結線図」）
  - 「足す」のタブに、「場所の実物を、この図に載せる」（載っていない実物の一覧。1 つずつ載せる、部屋を選んでまとめて載せる）。「選択」に、「この図から外す」と「実物を消す」（別のボタン。消すほうは、これまでどおり確認を取る）
  - 「管理」のタブ：図を作る、名前を変える、消す（消す前に確認。「実物と結線は消えません」と添える）

- [ ] **Step 1: 失敗するテストを書く**
  - `toDiagram`：Review Focus 4 の 5 つの場合。箱の位置が図ごとに違う。同じ線が 2 枚の図に出る。載っていない実物は、箱にも線にもならない。相手の印の `diagramIds` に、相手が載っている図が入る（どの図にも無ければ空）。
  - 図を切り替えると、箱の並びが替わり、選択が外れ、最初の収めがやり直される。
  - 実物を作ると、開いている図に載る（`diagram_id` を送る）。ケーブルをはさんでつなぐときも送る。
  - 位置の保存が、開いている図の経路へ送られる。図を切り替えた直後に、前の図の保存が、新しい図へ送られない（切り替えの前に、残りを送り切る）。
  - 載せる：載っていない実物の一覧から 1 つ。部屋を選んで、その部屋の実物（載っていないものだけ）を 1 回で。位置は、見えている範囲の空いている所（`placeNear`）で、互いに重ならない。
  - 外す：箱が消え、実物は「足す」の一覧に戻る。線の相手だった箱には、印が出る。
  - 相手の印を選ぶと、「選択」に、相手の名前、「この図に載せる」、相手が載っている図へのリンクが出る。載せると、印が線に変わる。
  - 図が別のタブで消されていたとき：どの操作でも、最初の図（か、図の無い状態の画面）へ移り、「結線図が見つかりません。ほかの画面で消された可能性があります」と出る（配置図の部屋と同じ道を使う）。
  - 図を消す：開いている図を消すと、最初の図へ移る。最後の 1 枚を消すと、図の無い状態の画面。
  - 一覧（「一覧」のタブ）には、この図に出ている線と、相手がこの図に無い線（「（この図に無い）相手の名前」と添える）が出る。
- [ ] **Step 2: 失敗を確かめる**　`pnpm --dir web exec vitest run src/places`　Expected: FAIL
- [ ] **Step 3: 実装する。** 画面は、実物の `x`、`y` と、場所ごとの位置の保存を、使わなくなる（Task 6 で消すため、参照を残さない）。
- [ ] **Step 4: 既存の e2e を直す**（`diagram.spec.ts`、`places.spec.ts`、`plan.spec.ts` の、URL と、図を開く手順）
- [ ] **Step 5: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0
- [ ] **Step 6: 画像を撮る**（1280 と 390：2 枚の図で同じ実物、相手の印、「足す」の載せる一覧、「管理」、図の無い状態）。開いて確かめる
- [ ] **Step 7: Commit**　`feat(web): 1 つの場所に、結線図を何枚でも作れる`

### Task 6: 古い形を消す

**Files:**
- Create: `api/migrations/0017_drop_diagram_position_from_items.sql`
- Modify: `api/src/Places/Items.php`、`ItemController.php`、`ItemInput.php`、`Connections.php`、`ConnectionController.php`、`Graph.php`、`api/src/Kernel.php`、`web/src/places/types.ts`、`scripts/deploy` の後の確認（古い経路を見ている所があれば）
- Test: 既存のテストから、古い形の分を消す・直す

**Interfaces:**
- Produces:
  - `items` から `diagram_x`、`diagram_y` を消す（`ALTER TABLE items DROP COLUMN diagram_x, DROP COLUMN diagram_y`）
  - 実物の応答と graph の実物から、`x`、`y` が無くなる。`PUT /places/{id}/layout` が無くなる（404）
  - `POST /places/{id}/items` は、`diagram_id`、`x`、`y` が必須。`POST /places/{id}/connections` は、`via.definition_id` があるとき `diagram_id` が必須（無ければ 422 `fields.diagram_id`）

- [ ] **Step 1: 失敗するテストを書く・直す。** 実物の応答に `x`、`y` が無い。古い経路が 404。`diagram_id` なしで実物を作ると 422。`0017` まで適用した後、graph、実物を作る・変える・消す、つなぐ、配置図に置く、が通る（既存のテストが、そのまま通ればよい）。
- [ ] **Step 2: 失敗を確かめる**　`…/phpunit --filter Places`　Expected: FAIL
- [ ] **Step 3: SQL を足し、古い列を読み書きする所を、サーバと画面の両方から消す。** `grep -rn "diagram_x\|diagram_y" api/src web/src e2e` が 0 件になること。
- [ ] **Step 4: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0　`scripts/rehearse-deploy.sh`　Expected: 「稽古: 成功」（`0017` まで）
- [ ] **Step 5: Commit**　`refactor: 結線図での位置を、実物の列から消す`

### Task 7: 種類で絞る

**Files:**
- Create: `web/src/places/families.ts`（形と仲間、`familyOf(shape)`、`FAMILIES`、`useOnly()`（URL の `only` を読む・書く））
- Modify: `web/src/places/workspace/TopBar.tsx`、`diagram/model.ts`（線に仲間を持たせる）、`diagram/Diagram.tsx`、`ItemNode.tsx`、`CableEdge.tsx`、`DiagramListTab.tsx`、`plan/planModel.ts`、`Plan.tsx`、`PlanItemNode.tsx`、`FurnitureNode.tsx`、`PlanEdge.tsx`、`PlanListTab.tsx`
- Test: `web/src/places/families.test.ts`、`diagram/model.test.ts`、`plan/planModel.test.ts`、`e2e/tests/filter.spec.ts`

**Interfaces:**
- Produces:
  - `type Family = 'usb' | 'video' | 'network' | 'power' | 'audio' | 'other'`、`familyOf(shape: string): Family`、`FAMILIES: { id: Family; label: string }[]`（ラベルは「USB」「映像」「ネットワーク」「電源」「音声」「そのほか」）
  - `families.test.ts` が、`PORT_SHAPES` のすべての形に仲間があることを確かめる（形を足したときに、仲間を決め忘れない）
  - 上の帯の「絞る」の選び（`<select>`。名前は「絞る」。最初の項目は「すべて」）

- [ ] **Step 1: 失敗するテストを書く**
  - `familyOf`：上の対応のとおり。知らない形は `other`。
  - 線の仲間：両端が同じ仲間／違う仲間（両方に出る）／直接の結線／ケーブルをはさんだ線（相手の箱の端子で決める）。
  - 絞ると：仲間でない線が描かれない（DOM に無い）。仲間の端子を持たない箱に、薄い印（`data-dim`）。仲間でない端子にも薄い印。家具は薄い。相手がこの図に無い印も、同じに絞る。「一覧」のタブも、同じ線だけになり、「◯◯だけを表示しています」と出る。
  - 絞ったまま、つなぐ・外す・動かすが、できる。絞っても、箱の位置と、図の収まり方は変わらない（収め直さない）。
  - URL：`?only=power` で開くと絞られている。選びを変えると URL が変わる（履歴は足さない。`replace`）。結線図と配置図を行き来しても、図や部屋を切り替えても、引き継ぐ。知らない値は「すべて」。
  - 配置図：線の仲間で絞る。距離と「足りないかもしれません」は、出ている線の分だけ。
- [ ] **Step 2: 失敗を確かめる**　Expected: FAIL
- [ ] **Step 3: 実装する。** 仲間の判定は `families.ts` の 1 か所。結線図と配置図は、同じ関数を使う。
- [ ] **Step 4: e2e を 1 本書く**（`filter.spec.ts`：HDMI の線と電源の線がある図で、「電源」に絞ると、HDMI の線が消え、電源の線が残り、読み込み直しても絞られている。配置図へ移っても絞られている）
- [ ] **Step 5: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0
- [ ] **Step 6: 画像を撮る**（1280 と 390、明・暗：結線図と配置図で、絞る前と後）。薄い箱の字が、読めること（コントラスト）を、開いて確かめる
- [ ] **Step 7: Commit**　`feat(web): 線を種類で絞って見る`

### Task 8: 家具を回す

**Files:**
- Modify: `api/src/Places/PlacementInput.php`、`Placement.php`（`layout` を広げる）、`web/src/places/plan/planModel.ts`（`rotateFurniture`）、`usePlanSave.ts`（か `usePlanActions.ts`）、`PlanSelectionTab.tsx`、`editApi.ts`
- Test: `api/tests/Places/PlacementEndpointTest.php`、`web/src/places/plan/planModel.test.ts`、`PlanSelectionTab.test.tsx`、`e2e/tests/plan.spec.ts`

**Interfaces:**
- Produces:
  - `PUT /rooms/{id}/layout` の `furniture` の要素に、任意の `width_cm`、`depth_cm`。`items` の要素に、任意の `rotation`
  - `rotateFurniture(furniture: Furniture, riders: Item[]): { furniture: {id, x_cm, y_cm, width_cm, depth_cm}; items: {id, x_cm, y_cm, rotation}[] }`
  - 家具を選んだときの「選択」に、ボタン「90 度回す」

- [ ] **Step 1: 失敗するテストを書く**
  - サーバ：大きさを付けた家具が、位置と一緒に変わる。片方だけ（`width_cm` だけ）は 422。範囲の外の大きさは 422。変えた後に部屋からはみ出すと 422（`fields.furniture`）。`rotation` を付けた実物の向きが変わる。45 は 422。1 つでも誤りなら、家具も実物も、1 つも変わらない。大きさと向きを付けない本文は、これまでどおり。
  - `rotateFurniture`：計画の式のとおり（幅 120 × 奥行き 60 の机、左上 (100, 100)、上の実物 (130, 110) 向き 0 → 机は (130, 70) の 60 × 120、実物は (180, 100) 向き 90）。4 回で、家具も、上の実物も、元の位置と向きに戻る（幅と奥行きの差が奇数のときも）。上に何も無い家具。正方形の家具（位置は変わらず、上の実物だけが回る）。
  - 画面：「90 度回す」を押すと、1 回の PUT で、家具と上の実物が送られる。床の実物は送られない。422 のとき、「回すと、部屋の外に出ます」と出て、図は元のまま。動かした直後（位置の保存が残っている間）に押しても、動かした分が失われない（先に送り切る）。
- [ ] **Step 2: 失敗を確かめる**　Expected: FAIL
- [ ] **Step 3: 実装する。** 上の実物の判定は、既存の `carried`／`furnitureUnder` を使う。新しく書かない。
- [ ] **Step 4: e2e に 1 件足す**（机と、上の PC と、床のモニター。回すと、API で読んだ机の大きさが入れ替わり、PC の位置と向きが式のとおりで、モニターは変わらない）
- [ ] **Step 5: 通ることを確かめる**　`scripts/test.sh`　Expected: exit 0
- [ ] **Step 6: 画像を撮る**（回す前と後。1280）。開いて確かめる
- [ ] **Step 7: Commit**　`feat: 家具を 90 度ずつ回す。上に置いたものも一緒に回る`

### Task 9: ブラウザでの通しの確認（結線図を何枚でも、パネル）

**Files:**
- Create: `e2e/tests/diagrams.spec.ts`、`e2e/tests/panel.spec.ts`
- Modify: `e2e/tests/fixtures.ts`、`flow.ts`

- [ ] **Step 1: `diagrams.spec.ts` を書く**
  1. 場所を作ると「全体」の図があり、`/places/:id` がその図へ移る。
  2. 図を作り、「全体」にある 2 台のうち 1 台を載せる。箱の位置を動かす。「全体」へ戻ると、「全体」での位置は変わっていない（API で読んで比べる）。
  3. 2 枚目の図に、相手がこの図に無い印が出る。印から相手を載せると、線になる。
  4. 2 枚目の図でつないだ線が、「全体」にも出る。
  5. 図から外す → 実物は残り（「足す」の一覧に出る）、「全体」には箱も線も残る。実物を消す → どの図からも消える。
  6. 部屋に置いた 2 台を、部屋を選んで、まとめて新しい図に載せる。
  7. 図を消す → 実物と結線は残る。最後の図を消すと、図の無い状態の画面になり、そこから図を作れる。
  8. ほかの人の図の URL は「見つかりません」。ほかの人の図へ載せる・外す・位置の保存は、404 で、相手の内容は変わらない（API を直接呼ぶ。2 人目の利用者）。
  9. 別のタブで図が消された後に操作すると、最初の図へ移り、理由の文が出る。
- [ ] **Step 2: `panel.spec.ts` を書く**
  1. desktop：図の枠が、帯とパネルを除いた画面の残りを占める（枠の大きさを測る）。ページが縦にも横にもスクロールしない。パネルをたたむと、図の枠が広がり、読み込み直しても、たたんだまま。
  2. desktop：キーボードだけで、タブを移り、「一覧」から線を選び、「選択」で外す。
  3. mobile：パネルは下から引き出す形。閉じているとき、図が画面いっぱい。箱をタップすると、パネルが開いて「選択」になる。引き出した状態でも、図の見えている部分の箱をタップできる。横にスクロールしない。
  4. 結線図と配置図を行き来しても、帯と、パネルの開閉が保たれる。
- [ ] **Step 3: 確かめる**　`scripts/test.sh` を 3 回（どれも exit 0）。新しい 2 つの spec と `filter.spec.ts` を `--repeat-each=5 --workers=1`（すべて通る）。`scripts/rehearse-deploy.sh`（成功）。テスト用の利用者（`e2e-`）が残っていない
- [ ] **Step 4: Commit**　`test(e2e): 結線図を何枚でも、図の画面のパネルの通しの確認`

### Task 10: 全体の見直し、確認用の環境、記録

- [ ] **Step 1: ブランチ全体のレビュー**（Review Focus の 5 点と、持ち越しの仕分け）。直しは 1 回、再確認は 1 回。
- [ ] **Step 2: 最後の HEAD で `scripts/test.sh`。実名の検査**（`.private-names` の値が、差分、コミットの文、管理下のファイルに 0 件）。
- [ ] **Step 3: 利用者に、push の承認を尋ねる。** push の後、GitHub Actions（PHP 8.3・8.4・8.5、web、deploy-tool、dist）を見る。
- [ ] **Step 4: 利用者に、確認用の環境へのデプロイの承認を尋ねる。** `scripts/deploy.sh staging --yes`。`0013`〜`0017` が適用されること、デプロイ後の確認がすべて OK であることを見る。**デプロイの前に、利用者に伝える**：確認用の環境のいまの場所は、「全体」という図 1 枚に、いまの位置のまま移る。古い列は消えるので、区切り 6 のコードへは戻せない。
- [ ] **Step 5: 利用者に、ブラウザで見てもらう点を渡す**（PC とスマホ：いまある場所が「全体」にそのまま出ているか、図を足す、載せる・外す、相手の印、種類で絞る、家具を回す、パネルの配置とたたみ方、スマホでの引き出し）。
- [ ] **Step 6: 設計書 9.3 に実測を書く。`docs/journal/07-diagrams-and-layout.md` と `articles/07-diagrams-and-layout.md`（Git 管理外）を書く。**
- [ ] **Step 7: 利用者に、main へのマージの承認を尋ねる。** 本番には出さない。
