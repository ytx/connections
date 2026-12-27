# 一覧と結線の直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 区切り 9 を確認用の環境で使った利用者の要望（2026-12-27）を入れる。線を直角にそろえ、一覧を 2 つの図で同じ「場所の実物の全部」にして並べ替えられるようにし、結線は詳細の「つながり」から選び、「選ぶのをやめる」を外し、ケーブルの端を別の端子へ挿し直せるようにする。

**Architecture:** API は 1 つ足す（`POST /connections/{id}/move`。いまの「つなぐ」の中の道を、元の結線を消す形で使い回す）。テーブルは変えない。画面は、2 つの図が同じ一覧の部品（`ItemList`）を使い、行の中身は、図ごとの純粋な関数（`diagramRows`、`planRows`）が作る。「つながり」は、図によらない線の一覧（`allLines`）から作る。挿し直しは、React Flow の線の付け替えの機能（`onReconnect`）と、線の詳細の欄の 2 つの道。

**Tech Stack:** 素の PHP（8.3〜8.5）、PHPUnit、React 19、`@xyflow/react` 13.1、TanStack Query、素の CSS（`web/src/index.css`）、`lucide-react`（`web/src/ui/icons.ts` 経由）、Vitest、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md` の 5.15 節（5.5 節の結線の規則、5.12・5.14 節のパネルの決まりは、5.15 節で替わる所を除いて、そのまま）。

**ブランチ:** `feat/list-and-reconnect`（main `635d537` から。設計書のコミットが先に入っている）。

## Global Constraints

- 文、コメント、コミットの文は日本語。コミットは `feat/list-and-reconnect` に、`git add` はファイルの名前を指定して（`git add -A`、`git add .` を使わない）。
- 触れない・開かない：`.env.*`、`.private-names`、`articles/`、`work/`、`system-support-*`。push、デプロイ、main へのマージはしない。
- テーブルは変えない。Composer と npm の依存は足さない。
- CLAUDE.md の Global Constraints（`Authorization` ヘッダを使わない、PHP の設定を書かない、ほか）を守る。ほかの人の結線は、あることも教えない（404）。実物・場所の名前や位置を、ログやエラーの応答に書かない。
- 最初に読み込む JavaScript の上限は 111,000 バイト（`scripts/check-bundle.sh`）。上げない。超えたら止まって報告する。
- 色だけで伝えない（薄い行には、理由の文を添える）。文字と地の比は 4.5 以上、線は 3 以上（`web/src/app/contrast.test.ts`）。押せる大きさは、狭い画面で 44 px 以上。
- アイコンは `web/src/ui/icons.ts` から。アイコンだけのボタンは `IconButton`（`aria-label` と `title`）。同じ一覧に、同じ名前のボタンを並べない（名前に、実物の名前を入れる）。
- 幅 768 px 未満が「狭い画面」（`useSheet`）。
- 覚えるキー：`cx.list.sort`（`name` か `kind`。壊れた値は `name`）。
- React Flow は v13。v12 向けの書き方は、そのままでは動かない。使う前に、入っている型（`web/node_modules/@xyflow/react/dist/index.d.ts`）で、名前と引数を確かめる。
- この機械では、php と composer は Docker の中だけ。`docker compose` には `--env-file .env.dev`。`scripts/test.sh` は、同時に 2 つ走らせない・外から止めない。voicevox に触れない。
- 画面を変えた Task は、1280 px と 390 px、明るい・暗い配色の画像を撮り、自分で開いて確かめてから報告する。

## Review Focus

1. **挿し直しの途中で、ほかの画面が先に変えていた**（放した端子が、もうふさがっている。元の結線が、もう無い）：何も壊さず、いまの「つなぐ」と同じ知らせを出し、図を取り直す。元の線が消えたままにならない（サーバは、消すのと作るのを、1 つのトランザクションで行う）。→ Task 1、Task 7。
2. **詳細に書きかけがあるまま、一覧の「載せる」を押す・Esc を押す**：選んでいるものが変わらない操作では、書きかけが残る。別の行や、つながりの行を押して選び直したときは、いままでどおり、その内容に替わる（確かめは出さない。区切り 9 からの動き。計画の最初の版は、確かめがあると思い込んでいた。進行役の決定、2026-12-27）。→ Task 4、Task 6。
3. **図に出ていない実物を選んだまま、その実物を載せる／図を替える／別の画面で消される**：選んだままでよいものは選んだまま（載せたら、図の箱も選ばれる）、無くなったものは、詳細が空に戻る。落ちない。→ Task 4、Task 5。
4. **実物が多い場所（300 個）で、並べ替えを替える・1 行選ぶ**：一覧の全部の行を作り直して、もたつかない（行の中身は `useMemo`、並べ替えは 1 回）。名前が同じ実物が並んでも、順が毎回同じ（同じ名前は id の順）。→ Task 4。
5. **入力の最中の Esc**（名前の欄、長さの欄、ケーブルを選ぶ一覧、メニュー、モーダル、確かめのボタン）：それぞれの、いまの Esc の動き（やめる、閉じる）だけが起き、選ぶのをやめない。→ Task 6。

---

### Task 1: 結線の端を替える API

**Files:**
- Modify: `api/src/Places/Connections.php`、`api/src/Places/ConnectionController.php`、`api/src/Kernel.php`、`web/src/places/api.ts`、設計書（6 章の API の一覧に 1 行）
- Test: `api/tests/Places/`（結線のテストがある所に、`ConnectionMoveTest.php`）、`web/src/places/api.test.ts`

**Interfaces:**
- Produces: `POST /api/connections/{id}/move`、本文 `{"from": {"item_id": int, "port_id": int}, "to": {"item_id": int, "port_id": int}}`。応答は、`POST /places/{id}/connections` で直接つないだときと同じ形（結線 1 つ）。変えなかったとき（`to` が `from` と同じ）は 200、替えたときは 201。
- Produces: `Connections::move(int $connectionId, int $ownerId, array $from, array $to): array`（`connectInLockedPlace` を、`$via = null`、`$replacing = $connectionId` で呼ぶ。残る側は、元の結線で居た側（a か b）のまま）。
- Produces（画面）: `moveConnection(connectionId: number, from: End, to: End): Promise<ConnectResult>`（`web/src/places/api.ts`）。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - 直接の結線の片方を、空いている端子へ替える：201。元の結線の id は無くなり、新しい結線は、残る側と `to`。残る側は、a・b の同じ側。
  - ケーブルをはさんだ結線（機器の端子とケーブルの端子）の、機器の側を替える：201。ケーブルの反対側の結線は、そのまま。
  - 形・オス・メスが合わない端子へ：201 で、警告（`shape`／`gender`）が載る。
  - `to` が `from` と同じ：200、何も変わらない（結線の id も同じ）。
  - `from` がその結線の端でない：422 `fields.from`。`to` がこの場所の実物でない・その定義の端子でない：422 `fields.to`。本文に知らないキー：422 `fields.body`。`from`・`to` の形が違う：422。
  - `to` がふさがっている：409（「つなぐ」と同じコード）。元の結線は、残っている。
  - 直接の結線で、残る側と `to` が同じ実物：422（`SAME_ITEM_MESSAGE`）。ケーブルの端子が残る側のときは、機器が同じでも通る。
  - ほかの人の結線、無い id：404。ログインしていない：401。
  - 途中で失敗したら、元の結線が残る（`to` がふさがっているときに、消えていないこと）。
  - 場所の `updated_at`／版の扱いが、「つなぐ」と同じに動く（いまの「つなぐ」のテストが見ている所を、同じ形で）。
- [ ] **Step 2: 実装。** 持ち主の確かめ（`placeIdOf` と場所の持ち主）、場所の行のロック、トランザクション、誤りの写し方（`write`）は、`insertCable` と同じ道を使う。経路は `Kernel.php` の結線の並びに足す。
- [ ] **Step 3:** 画面の `moveConnection` と、そのテスト（送る本文、応答の読み方、誤りのコード）。
- [ ] **Step 4:** PHPUnit（Docker の中）と、`cd web && npm test -- --run` が通る。設計書の API の一覧に 1 行。
- [ ] **Step 5:** コミット（`feat(api): 結線の端を、別の端子へ替える`）。

### Task 2: 線を、全部、直角に

**Files:**
- Modify: `web/src/places/diagram/route.ts`、`web/src/places/diagram/CableEdge.tsx`
- Test: `web/src/places/diagram/route.test.ts`

**Interfaces:**
- Produces: `stepRoute(s: Point, t: Point): Route`（反対側の端子で、途中に箱が無いとき。両端の中ほどの x で、1 度、縦に折れる。高さが同じなら、まっすぐ）。
- Produces: `roundedPath(points: Point[], radius?: number): string`（折れ線の角を、半径 8 px の弧で丸めた SVG の path。線分が短くて弧が入らない角は、入る半径まで小さくする。点が 2 つなら、まっすぐ）。`Route.path` は、3 つの通り道（`sameSideRoute`、`oppositeSideRoute`、`stepRoute`）とも、これで作る。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - `roundedPath`：直角 1 つで、`M`、`L`、弧（`Q` か `A`）、`L` の順になり、弧の両端が、角から 8 px。線分が 10 px のとき、半径は 5 px 以下。同じ点が続く・一直線の 3 点では、弧を入れない。数は、小数 2 桁までに丸める。
  - `stepRoute`：`s` が左、`t` が右で、点は 4 つ（`s`、中ほど上、中ほど下、`t`）。高さが同じなら 2 つ。ラベルの点は、縦の線分の中ほど。
  - いまの `sameSideRoute`・`oppositeSideRoute` のテストが、点の並びについて、そのまま通る（path の文字を見ている所だけ、直す）。
- [ ] **Step 2: 実装。** `CableEdge.tsx` から `getBezierPath` を外す。`oppositeSideRoute` が `null` を返すとき（途中に箱が無い）と、箱の大きさがまだ分からないときは、`stepRoute`。右の端子が、相手の左の端子より右にある（戻る向き）ときの通り道は、いまの `oppositeSideRoute` に任せる（`null` なら `stepRoute` で、線が箱に重なってもよい。いまの曲線と同じ扱い）。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。画像（線が 6 本以上ある図。途中に箱がある線、同じ側の線、まっすぐの線を含む。1280、明るい・暗い）を開いて、曲線が残っていないこと、角が丸いこと、ラベルが線に重なっていないことを確かめる。
- [ ] **Step 4:** コミット（`feat(web): 結線図の線を、全部、直角にそろえる`）。

### Task 3: 詳細の「つながり」

**Files:**
- Create: `web/src/places/links.ts`、`web/src/places/links.test.ts`、`web/src/places/workspace/LinkList.tsx`、`web/src/places/workspace/LinkList.test.tsx`
- Modify: `web/src/places/diagram/SelectionPanel.tsx`（箱の詳細）、`web/src/places/plan/PlanPanel.tsx`（実物の詳細）、`web/src/index.css`
- Test: `SelectionPanel.test.tsx`、`PlanPanel.test.tsx`

**Interfaces:**
- Produces（`links.ts`）:
  ```ts
  export type ItemLink = {
    key: string            // Line.key（図によらない）
    portLabel: string      // この実物の側の端子の名前
    other: { itemId: number; title: string; portLabel: string }
    cable: { itemId: number; label: string } | null
    warnings: string[]     // warningTexts(line)
  }
  export function itemLinks(graph: Graph, itemId: number): { links: ItemLink[]; free: number }
  ```
  `allLines(graph)`（`diagram/model.ts`）から、端がこの実物の線を拾う。並びは、定義の端子の順。`free` は、結線の無い端子の数。端子の名前は、箱と同じ作り方（`definitions/portNames.ts`）。
- Produces（`LinkList.tsx`）: `<LinkList links free note?: (link) => string | null extra?: (link) => ReactNode onPick?: (link) => void canPick?: (link) => boolean />`。見出しは「つながり」（`h3`）。行は、`端子 → 相手の実物 — 相手の端子`、ケーブルがあればその名前、`note`（「（この図に無い）」など）、警告（⚠ と文。`line-warning`）、`extra`（配置図の距離）。`onPick` があり `canPick(link)` が真の行は、ボタン（名前は「（端子）のつながりを選ぶ: （相手）」）。つながりが 0 のときは「つながっていません」。その下に「空き n」（0 のときは出さない）。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - `links.test.ts`：直接の線、ケーブルの線（ケーブルの名前が入る）、同じ実物の 2 つの端子をケーブルでつないだ線（2 行になる）、片側だけつながったケーブルの箱、何もつながっていない実物（`links` は空、`free` は端子の数）、警告つきの線。
  - `LinkList.test.tsx`：行の文、ボタンになる行とならない行、警告、空き、0 のときの文。
  - `SelectionPanel.test.tsx`：箱を選ぶと「つながり」が出る。行を押すと、その線が選ばれる（`onSelect` に `{type:'line', key}`）。相手がこの図に無い行は「（この図に無い）」が付き、押すと相手の印（`{type:'stub', key}`）。種類で絞って、線も印も見えていない行は、ボタンにならない。
  - `PlanPanel.test.tsx`：実物を選ぶと「つながり」が出る。相手がこの部屋に置いてあれば距離（`distanceText`）と、短いときの警告（`SHORT_TEXT`）。別の部屋なら部屋の名前、置いていなければ「置いていません」。ボタンにはならない（ケーブルを選ぶのは Task 5）。
- [ ] **Step 2: 実装。** `SelectionPanel` に、選び直すための props `onSelect: (s: Selection) => void` を足す（`Editor.tsx` が、一覧と同じ道（書きかけの確かめを通る）を渡す）。「つながり」は、名前の欄・「定義を見る」の下、「この図から外す」の上。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。画像（つながりが 3 つ以上ある実物。結線図と配置図。1280 と 390、明るい・暗い）。幅 240 px でも、文が切れずに折り返すこと。
- [ ] **Step 4:** コミット（`feat(web): 実物の詳細に、つながりを出す`）。

### Task 4: 同じ一覧（結線図）と、並べ替え

**Files:**
- Create: `web/src/places/listRows.ts`、`web/src/places/listRows.test.ts`、`web/src/places/workspace/ItemList.tsx`、`web/src/places/workspace/ItemList.test.tsx`、`web/src/places/workspace/useListSort.ts`（＋テスト）
- Modify: `web/src/places/diagram/DiagramListTab.tsx`、`Editor.tsx`、`SelectionPanel.tsx`、`DiagramSelectionTab.tsx`、`DiagramAddTab.tsx`、`web/src/places/workspace/useSelection.ts`（要れば）、`web/src/ui/icons.ts`、`web/src/index.css`、e2e（`e2e/tests/diagram.spec.ts`、`panel.spec.ts`、`filter.spec.ts` の、一覧の結線を使っている所）
- Delete: `web/src/places/diagram/ConnectionList.tsx`、`ConnectionList.test.tsx`（中の確かめのうち、いまも要るものは、新しいテストへ移す）、使う所が無くなった `FilterNote` の一覧での呼び出し

**Interfaces:**
- Consumes: Task 3 の `itemLinks`（警告の有無）。
- Produces（`listRows.ts`）:
  ```ts
  export type ListSort = 'name' | 'kind'
  export type ListRow = {
    itemId: number
    kind: Kind
    title: string
    shown: boolean                 // いまの図に出ている
    note: string | null            // 小さな文（出ていない理由、配置図の位置）
    warning: string | null         // ⚠ の読み上げの文（無ければ null）
    action: 'put' | 'place' | null // 行の右のボタン（結線図は put、配置図は place）
  }
  export function sortRows(rows: ListRow[], sort: ListSort): ListRow[]
  export function diagramRows(graph: Graph, content: DiagramContent, diagramId: number): ListRow[]
  ```
  `sortRows`：`name` は `Intl.Collator('ja', { numeric: true })`、同じ名前は id の順。`kind` は 機器 → アダプタ → ケーブル、中は名前の順。
  `diagramRows`：`shown` は、箱がある実物と、`content.lines` の `cableItemId`。種類で絞る前の中身（`toDiagram` の結果）を渡す。出ていない行の `note` は「この図に無い」、`action` は、`offDiagram(graph, diagramId)` に入っている実物なら `put`。`warning` は、その実物の `itemLinks` に警告があれば「警告があります」。
- Produces（`ItemList.tsx`）: `<ItemList rows sort onSort selectedId onSelect(row) onAction(row) actionLabel(row) busy emptyAction? />`。上に「名前｜種類」の切り替え（`role="radiogroup"`、名前は「並べ替え」）。行は `li`（出ていない行に `is-off`、選んでいる行に `is-current`）、`KindIcon`、名前のボタン（`button.list-select`、`aria-current`）、小さな文、⚠、右のボタン（`IconButton`、名前は `actionLabel(row)`＝「（名前）をこの図に載せる」）。0 行のときは「実物は、まだありません」と、`emptyAction`（「足す」へ切り替えるボタン）。
- Produces（`useListSort.ts`）: `useListSort(): [ListSort, (s: ListSort) => void]`（`cx.list.sort`）。
- Produces: 結線図の `Selection` の `{type:'item', itemId}` は、箱が無い実物（この図に無い実物、線として描かれているケーブル）も指せる。線として描かれているケーブルの行は、`{type:'line', key}` を選ぶ。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - `listRows.test.ts`：`sortRows`（「機器 2」「機器 10」の順、同じ名前、種類の順）。`diagramRows`（箱がある、線のケーブル、この図に無い機器、どの図にも無い機器、つながっていないケーブル、警告つき）。
  - `useListSort`：最初は `name`、替えると覚える、壊れた値は `name`、`localStorage` が読めなくても落ちない。
  - `ItemList.test.tsx`：行の中身、薄い行に文が付く、選んでいる行の印、並べ替えの切り替えがキーボード（左右の矢印）で動く、右のボタンの名前が行ごとに違う、`busy` の間は押せない、0 行。
  - `Editor`／`DiagramPage` のテスト：一覧に、この図に無い実物が薄く出る。押すと、行に印、詳細に、その実物（名前の欄、定義を見る、つながり、「この図に載せる」、実物を消す）。図の箱は、選ばれない。「載せる」を押すと、箱が現れ、選ばれたまま。線のケーブルの行を押すと、線が選ばれる。一覧に「結線」の見出しが無い。「足す」に「この図に無い実物」の 1 つずつの一覧が無く、「部屋を選んで、まとめて載せる」は残る。種類で絞っても、一覧の行は減らない。
  - 図の上で選んだものの行に、印が付き、見える所へ寄る（行が画面の外のとき。`scrollIntoView({ block: 'nearest' })`）。
- [ ] **Step 2: 実装。**
  - 載せる位置は、いまの「この図に無い実物」の 1 つずつの「載せる」と同じ関数（`DiagramAddTab` が使っているもの）を、行のボタンから呼ぶ。
  - 箱が無い実物の詳細は、`SelectionPanel` に枝を足す（「この図から外す」の代わりに「この図に載せる」）。`Editor.tsx` の、選んだものがあるかの確かめ（`useSelection` の `exists`）を、「場所の実物にある」に広げる。図を替えても、実物を選んでいれば、選んだまま。
  - 一覧の行を作る所は `useMemo`（`graph`、中身、並べ替えが変わったときだけ）。
  - 一覧の上の「絞っています」（`FilterNote`）は、外す。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。e2e を直す・足す（一覧の行を押して選ぶ、この図に無い実物を行から載せる、並べ替えを替えて読み込み直しても同じ）。
- [ ] **Step 4:** 画像（出ている行と出ていない行が混ざった一覧、選んだ行、種類の順。1280 と 390、明るい・暗い）。薄い行の文字の比が 4.5 以上（薄くするのは、アイコンと地で、文字は読める濃さに）。
- [ ] **Step 5:** コミット（`feat(web): 一覧を、場所の実物の全部にして、並べ替えられるようにする（結線図）`）。

### Task 5: 同じ一覧（配置図）

**Files:**
- Modify: `web/src/places/listRows.ts`（＋テスト）、`web/src/places/plan/PlanListTab.tsx`、`PlanEditor.tsx`、`PlanPanel.tsx`、`PlanSelectionTab.tsx`、`PlanAddTab.tsx`、`Plan.tsx`（線の印）、`PlanEdge.tsx`、`web/src/index.css`、e2e（`e2e/tests/plan.spec.ts`）
- Delete: `web/src/places/plan/PlanList.tsx`、`PlanList.test.tsx`、`UnplacedList.tsx`、`UnplacedList.test.tsx`（中の確かめのうち、いまも要るものは、移す）

**Interfaces:**
- Consumes: Task 4 の `ItemList`、`ListRow`、`sortRows`、`useListSort`。Task 3 の `LinkList`、`itemLinks`。
- Produces: `planRows(graph: Graph, plan: Plan, roomId: number): ListRow[]`。
  - 機器・アダプタ：その部屋に置いてあれば `shown`、`note` は位置の文（いまの `positionText`）。どの部屋にも無ければ `note`「置いていません」、`action: 'place'`。ほかの部屋なら `note`「（部屋の名前）にあります」、`action: null`。
  - ケーブル：その部屋に線が描かれていれば（`plan.links` にある）`shown`、`note` は距離と、長さ（いまの `linkText` の後ろの部分）。無ければ `note`「この部屋に線がありません」。`action` は、いつも `null`。
  - `warning`：ケーブルが短い（`PlanLink.short`）とき「ケーブルが短い」。機器は、つながっているケーブルのどれかが短いとき、同じ文。
- Produces: 配置図の `PlanSelection` の `{type:'item', id}` は、その部屋に無い実物と、ケーブルも指せる。ケーブルを選んでいて、その部屋に線があれば、線に印（選んだ線の見た目。色だけにしない＝太さも変える）。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - `planRows`：上の場合の全部。種類で絞っていても（`plan.only`）、行は減らない（`shown` は、絞る前の線で決める）。
  - `PlanEditor`／`PlanPage` のテスト：一覧に、場所の実物の全部。置いていない実物の行の「この部屋に置く」で、部屋の真ん中に現れ、選ばれる。ほかの部屋の実物の行には、ボタンが無く、選ぶと詳細に「この部屋へ移す」（押すと移り、選ばれたまま）。ケーブルの行を選ぶと、詳細に、名前、長さの欄、両端、距離、短いときの警告、「定義を見る」。その部屋に線があれば、線に印。一覧に「ケーブル」「別の部屋へ」の見出しが無い。「足す」に「置けるもの」が無い。並べ替えは、結線図で選んだものと同じ。
  - 実物の詳細の「つながり」で、ケーブルがはさまっている行がボタンになり、押すと、そのケーブルが選ばれる。
  - 家具を選ぶ道（図の上で押す）は、いままでどおり。一覧には、出ない。
- [ ] **Step 2: 実装。** 置く・移すは、いまの `actions.placeItem`。ケーブルの詳細の欄は、結線図の `ItemForm`（`withName={false}` の形）を使い回せる範囲で使う。配置図からは、結線を変える操作（外す、替える、はさむ）は出さない（結線図で行う。詳細に、結線図へのリンクを 1 つ）。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。e2e を直す・足す（行から置く、ケーブルの行を選ぶ）。
- [ ] **Step 4:** 画像（置いてある・置いていない・ほかの部屋・ケーブルが混ざった一覧、ケーブルを選んだ図。1280 と 390、明るい・暗い）。
- [ ] **Step 5:** コミット（`feat(web): 配置図の一覧を、結線図と同じにする`）。

### Task 6: 「選ぶのをやめる」を外し、Esc でやめる

**Files:**
- Create: `web/src/places/workspace/useEscapeDeselect.ts`（＋テスト）
- Modify: `web/src/places/diagram/SelectionPanel.tsx`、`OnOtherDiagram.tsx`、`web/src/places/plan/PlanPanel.tsx`、`Editor.tsx`、`PlanEditor.tsx`、`Diagram.tsx`、`Plan.tsx`（空いている所を押したとき）、`web/src/index.css`、e2e の「選ぶのをやめる」を押している所

**Interfaces:**
- Produces: `useEscapeDeselect(active: boolean, deselect: () => void, detailRef: RefObject<HTMLElement | null>, focusEmpty: () => void): void`。`document` の `keydown` を聞く。効くのは、`active`（何か選んでいる）、`e.defaultPrevented` でない、焦点が `input`・`textarea`・`select`・`[contenteditable]` の中でない、`[role="dialog"]`・`[role="menu"]`・`[aria-expanded="true"]` のボタンが持つ開いた部品の中でない、モーダルが開いていない（`useModal`）とき。やめた後、焦点が `detailRef` の中にあったら `focusEmpty()`。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - hook：焦点が図・一覧・詳細のボタンにあるとき Esc でやめる。名前の欄で Esc を押すと、やめない（欄のいまの動きだけ）。メニュー・モーダル・消す前の確かめが開いているとき、やめない。何も選んでいないとき、何もしない。詳細の中に焦点があったら、空の詳細の焦点の置き場へ。一覧の行にあったら、そのまま。
  - 書きかけがあるとき：ほかの選び直しと同じ道（いまの `useSelection` の確かめ）を通る。
  - 3 つの詳細（実物・線・相手の印、配置図の実物・家具・ケーブル）に、「選ぶのをやめる」のボタンが無い。
  - 図の空いている所を押すと、選ぶのをやめる（結線図、配置図。いまの動きを、テストで固める。足りない所は、直す）。
- [ ] **Step 2: 実装。** 消した・外した後に詳細を閉じる道（`onClose`）は、残す（ボタンだけを外す）。狭い画面で、詳細の見出しの右が空くので、見出しの行の作り（`.selection-panel-head`）を、見出しだけに直す。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`、e2e。画像（詳細の見出し。1280 と 390）。
- [ ] **Step 4:** コミット（`feat(web): 「選ぶのをやめる」を外し、Esc と、図の空いた所でやめる`）。

### Task 7: ケーブルの端を、挿し直す

**Files:**
- Modify: `web/src/places/diagram/Diagram.tsx`、`useConnecting.ts`、`useDiagramActions.ts`、`SelectionPanel.tsx`、`CableEdge.tsx`（要れば）、`web/src/index.css`、設計書 9.1（確かめた React Flow の機能に 1 行）
- Create: `web/src/places/diagram/ReplugForm.tsx`（＋テスト）
- Test: `useDiagramActions.test.tsx`、`Editor.test.tsx`、`SelectionPanel.test.tsx`、e2e（`e2e/tests/diagram.spec.ts`）

**Interfaces:**
- Consumes: Task 1 の `moveConnection`。
- Produces: `DiagramActions.replug(line: Line, end: 'from' | 'to', to: End): Promise<Outcome>`。替える結線は、直接の線なら `connectionIds[0]`、ケーブルの線なら、`end` の側の結線（`from` の側が `connectionIds[0]`）。`from` は `line[end]`。うまくいったら、知らせ「挿し直しました」（info）と、警告があれば、つないだときと同じ警告。取り直した後、その線を選び直す（いまの `joined` の道。直接の線は、key が変わる）。409・404・422 は、いまの「つなぐ」と同じ文と動き。
- Produces: `<ReplugForm line end boxes busy onSubmit(to: End) onCancel />`。この図の、空いている端子を、`<select>` に「実物の名前 — 端子」で並べる（箱の並びの順）。直接の線では、残る側と同じ実物の端子を、入れない。空いている端子が無ければ、「空いている端子がありません」。
- Produces: 図の上の付け替え。選んでいる線だけ、両端に掴む所が出る。相手の印（stub）には、無い。

- [ ] **Step 1: 入っている React Flow の型で、線の付け替えの名前と引数を確かめる**（`onReconnect`、線ごとの `reconnectable`、掴む所の半径、付け替えの間の `isValidConnection` の呼ばれ方）。分かったことを、設計書 9.1 に 1 行。
- [ ] **Step 2: テストを書く（落ちることを確かめる）**
  - `useDiagramActions`：`replug` が、正しい結線の id と `from`・`to` で送る（直接の線、ケーブルの線の両方の端）。うまくいくと知らせ、警告つきなら警告も。409 で、いまの文と取り直し。書きかけがあるときは、選び直さず、知らせに足す（`joined` と同じ）。
  - `useConnecting`：付け替えの間は、残る側がふさがっていても、動かす側が空いていれば、つなげる。動かす側が、元の端子に戻るのは、つなげる（何も送らない）。直接の線で、残る側と同じ実物の端子は、つなげない。
  - `ReplugForm`：選べる端子、直接の線で同じ実物を除く、0 個のときの文、送る、やめる（Esc でも）。
  - `SelectionPanel`：線の詳細の、両端のそれぞれに「挿し直す」（名前は「（実物 — 端子）の側を挿し直す」）。押すと欄が開き、選んで送ると `replug`。相手の印の詳細には、無い。
  - e2e：線を選び、端を掴んで、別の空いている端子へ引く → 線が、その端子につながり、選ばれたまま。読み込み直しても、同じ。詳細の欄からも、同じことができる。
- [ ] **Step 3: 実装。** 引いている間の、端子の薄さは、新しい線を引くときと同じ（`connecting`）。端子の無い所で放したら、何も送らない。箱を動かす・新しい線を引く・線を選ぶ、のいまの動きを、変えない（掴む所は、選んでいる線にだけ）。掴む所は、狭い画面でも掴める大きさ（当たりは 44 px）。
- [ ] **Step 4:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`、e2e。画像（線を選んで、掴む所が出ている図。引いている途中。詳細の欄。1280 と 390、明るい・暗い）。
- [ ] **Step 5:** コミット（`feat(web): ケーブルの端を、別の端子へ挿し直す`）。

### Task 8: 全体の見直し、確認用の環境、記録

- [ ] **Step 1:** ブランチ全体の見直し（`superpowers:subagent-driven-development` の `references/final-review.md`）。直しは 1 回にまとめ、再確認を 1 回。設計書 5.15 を、実装で決まった形に合わせる。5.12・5.14 節に、5.15 で替わった所への読み替えを 1 行ずつ。
- [ ] **Step 2:** `scripts/test.sh` と `scripts/rehearse-deploy.sh` が、終了コード 0。実名の検査（`.private-names` の件数だけ）が 0 件。
- [ ] **Step 3:** 利用者の承認を得て、push、CI、確認用の環境へデプロイ。見てもらう点を渡す。
- [ ] **Step 4:** 記録：設計書 9.3 に実測。`docs/journal/10-list-and-reconnect.md`（公開。実名を書かない）と、`articles/10-list-and-reconnect.md`（Git 管理外。コミットしない）。CLAUDE.md の「文書」に、この計画を足す。
- [ ] **Step 5:** main へのマージの承認を尋ねる（本番には出さない）。台帳の `Ruling:` を、代償と一緒に、全件伝える。作業場の削除を相談する。
