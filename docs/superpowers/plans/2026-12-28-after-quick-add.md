# 区切り 12 の確認の後の直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 確認用の環境で出た指摘（フォームの並び、一覧と詳細の区切り、結線図の線の重なりとハンドル、配置図の一覧、左のパネルの開け閉め、「まとめて載せる」をなくす）を直す。

**Architecture:** 線のずれは、図ごと・結線ごとに 1 行（`diagram_lines`）で持ち、`GET /api/places/{id}/graph` に載せ、`PUT /api/diagrams/{id}/lines` で保存する。画面は、いまの「線ごとに通り道を求める」作りを変えず、求めた通り道の「いちばん長い縦の線分」を、(1) 図ごとの小さな置き場に届け出て、重なる線どうしで自動の車線を決め、(2) 保存したずれを足して、動かす。ほかは、見た目と並びの直し。

**Tech Stack:** PHP 8.3〜8.5（素）、MySQL 8.4、React 19 + TypeScript、`@xyflow/react` 13、素の CSS、Vitest、PHPUnit、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md` の 5.18 節（5.6・5.15・5.17 を読み替える）。

**Branch:** `feat/quick-add`（区切り 12 の続き）。

## Global Constraints

- `CLAUDE.md` の Global Constraints の全部（秘密の値・実名を書かない、`Authorization` ヘッダを使わない、PHP の設定を `.htaccess` に書かない、ほか）。
- 最初に読み込む JavaScript は、gzip で 111,000 バイトまで（`scripts/check-bundle.sh`。いま 110,431）。**上限を上げない。**超えそうなら、先に、台帳に送ってある「入口を約 300 B 減らす案」（`isStacked`・`lastStackedFrom` を `app/modalStack.ts` へ、アイコンの使い回し）を行う。それでも超えるなら、止まって報告する。
- 結線図の画面のコードは、後から読み込む塊のまま（入口へ引き込まない）。
- ほかの人のもの（図、結線）は、あることも教えない（404）。
- API は、キーの組がちょうど合う本文だけを受ける（いまの `DiagramItemController::layout` と同じ流儀）。
- 色だけで伝えない。一覧で薄くした行の理由は、見えなくても、読み上げには残す。
- 動きは `prefers-reduced-motion` に従う。押せる所は 44 px 以上の当たり。
- 文は日本語。利用者に見える文に、実装の言葉（lane、dx など）を出さない。
- `git add` は、ファイルの名前を指定する。`work/`、`system-support-*`、`articles/` をコミットしない。
- テストから、本物の Claude の API を呼ばない。`scripts/test.sh` を同時に 2 つ走らせない。

## Review Focus

1. 箱を動かしている最中に、車線の届け出と描き直しが回り続けない（届け出た値が同じなら、知らせない。自分の車線が変わった線だけが描き直す）。
2. 線が 1 本だけ・まっすぐ（縦の線分が無い）・箱の大きさがまだ分からない、のとき、ハンドルを出さず、落ちない。
3. 引っ張っている最中に graph が取り直されても、手の中の値が戻らない。離したときの保存が失敗したら、元の位置へ戻して、知らせる。
4. 結線を消す・ケーブルをはさむ／抜く（結線の id が替わる）と、古いずれが残らない・別の線に付かない。
5. 図を拡大・縮小しているとき、引っ張った量が、図の座標で合う（画面の px をそのまま使わない）。

---

### Task 1: API — 線のずれを持つ

**Files:**
- Create: `api/migrations/0031_create_diagram_lines.sql`
- Create: `api/src/Places/DiagramLines.php`、`api/src/Places/DiagramLineController.php`、`api/src/Places/DiagramLineInput.php`
- Modify: `api/src/Kernel.php`（道を 1 つ）、`api/src/Places/Graph.php`（`diagram_lines` を足す）
- Modify: `web/src/places/types.ts`（`Graph` に `diagram_lines`）と、graph の作り物を持つテストの土台
- Test: `api/tests/Places/DiagramLinesTest.php`、`api/tests/Places/GraphTest.php`（あるものに足す）

**Interfaces:**
- Produces（テーブル）: `diagram_lines (diagram_id BIGINT UNSIGNED NOT NULL, connection_id BIGINT UNSIGNED NOT NULL, dx INT NOT NULL, PRIMARY KEY (diagram_id, connection_id))`。外部キーは 2 つとも `ON DELETE CASCADE`（図が消える・結線が消えると、行も消える）。列の型は、`diagrams.id`・`connections.id` に合わせる。
- Produces（API）: `PUT /api/diagrams/{id}/lines`、本文 `{"lines":[{"connection_id":<int>,"dx":<int>}]}`。`lines` は 1〜300 個。`dx` は −2000〜2000 の整数。`dx` が 0 の行は、その行を消す。成功は 200 `{"ok":true}`（`layout` と同じ形）。ほかの人の図・無い図は 404。その図の場所の結線でない `connection_id` が 1 つでもあれば 422 で、全部を取り消す。キーの過不足・型の違い・範囲の外は 422。
- Produces（graph）: `GET /api/places/{id}/graph` の応答に `diagram_lines: [{"diagram_id":<int>,"connection_id":<int>,"dx":<int>}]`（その場所の全部の図の分。`diagram_id`、`connection_id` の順）。
- Produces（web の型）: `web/src/places/types.ts` に `GraphDiagramLine = { diagram_id: number; connection_id: number; dx: number }`、`Graph.diagram_lines: GraphDiagramLine[]`。

- [ ] **Step 1: 落ちるテストを書く** — `DiagramLinesTest`:
  - `testSavesAndReturnsInGraph`: 2 行を保存 → graph の `diagram_lines` に 2 行。
  - `testOverwritesSameLine`: 同じ `connection_id` に `dx` 16 → 24 で、行は 1 つ、`dx` は 24。
  - `testZeroDeletesRow`: `dx` 0 で、行が消える（無い行に 0 でも 200）。
  - `testRejectsOutOfRange`: `dx` 2001、−2001、1.5、`"8"` は 422、何も変わらない。
  - `testRejectsConnectionOfOtherPlace`: 自分の別の場所の結線は 422、同じ本文のほかの行も入らない。
  - `testOthersDiagramIs404`、`testUnknownKeysAre422`、`testEmptyAndTooManyAre422`（0 個、301 個）。
  - `testRowGoesWhenConnectionDeleted`、`testRowGoesWhenDiagramDeleted`。
- [ ] **Step 2: 落ちることを確かめる** — `docker compose --env-file .env.dev run --rm api vendor/bin/phpunit tests/Places/DiagramLinesTest.php`（実際の呼び方は、`scripts/test.sh` の中の PHPUnit の行に合わせる）。
- [ ] **Step 3: 実装する** — マイグレーション、`DiagramLines`（`save(int $diagramId, array $lines): void`、`forPlace(int $placeId): array`）、入力の検査、コントローラ、道、`Graph`。1 つのトランザクションで。
- [ ] **Step 4: web の型と、graph の作り物を直す** — `diagram_lines` を足す（空の並び）。`cd web && npx vitest run` が通る。
- [ ] **Step 5: 通ることを確かめ、コミット** — `feat(api): 結線図の線のずれを、図ごとに持つ`

### Task 2: 画面 — 重なる線を、自動でずらす

**Files:**
- Modify: `web/src/places/diagram/route.ts`、`web/src/places/diagram/CableEdge.tsx`、`web/src/places/diagram/Diagram.tsx`
- Create: `web/src/places/diagram/laneStore.ts`
- Test: `web/src/places/diagram/route.test.ts`、`web/src/places/diagram/laneStore.test.ts`、`web/src/places/diagram/Diagram.test.tsx`

**Interfaces:**
- Produces（`route.ts`）:
  - `export type Vertical = { index: number; x: number; y0: number; y1: number }`（`points[index]` と `points[index + 1]` が、その線分。`y0 <= y1`）
  - `export function mainVertical(points: Point[]): Vertical | null` — いちばん長い縦の線分（同じ長さなら先のもの）。両端の点に触れる線分（端子から直に縦へ出るもの）と、長さ 0 のものは数えない。無ければ `null`。
  - `export function shiftRoute(route: Route, dx: number): Route` — `mainVertical` の線分の x を `dx` だけ動かし（前後の横の線分が伸び縮みする）、`path` を `roundedPath` で作り直し、`labelX` も `dx` だけ動かす。`dx` が 0、または縦の線分が無ければ、同じ `route` を返す。
  - `export const LANE_STEP = 8`
  - `export function lanes(entries: { key: string; x: number; y0: number; y1: number }[]): Map<string, number>` — x の差が `LANE_STEP` より小さく、y の範囲が重なるものを、同じ組にする（つながりは、たどって広げる）。組の中は、`top * y0` の小さい順（同じなら `key` の順）に並べ（`top` は、縦の線分の上の端で、横の線分が出る向き。−1 は左、1 は右。`Vertical` と入り口の行に足す。線が交わらない順）、`(i - (n - 1) / 2) * LANE_STEP` を返す。1 本だけの組は 0。
- Produces（`laneStore.ts`）: `createLaneStore(): LaneStore`。`report(key: string, v: Vertical | null): void`（同じ値なら何もしない）、`subscribe(fn): () => void`、`laneOf(key: string): number`。`LaneContext`（`createContext<LaneStore | null>(null)`）。`useLane(key: string, v: Vertical | null): number`（描いた後に届け出て、自分の車線だけを `useSyncExternalStore` で読む。片付けで `report(key, null)`）。
- `Diagram.tsx` が、図ごとに 1 つ `createLaneStore()` を作り、`LaneContext` で配る。`CableEdge` は、求めた通り道（3 通りとも）に、`shiftRoute(route, lane)` を掛けて描く。

- [ ] **Step 1: 落ちるテストを書く**
  - `route.test.ts`: `mainVertical`（1 度折れる線 `[s, {x:100,y:0}, {x:100,y:80}, t]` → `{index:1, x:100, y0:0, y1:80}`／まっすぐ → `null`／縦が 2 つなら長いほう）、`shiftRoute`（`dx` 16 で 2 点の x が 116、`labelX` も +16、`path` が変わる／`dx` 0 は同じ参照）、`lanes`（同じ x・重なる y の 3 本 → −8、0、8 を `key` の順に／y が離れた 2 本 → 0、0／x が 8 離れた 2 本 → 0、0／入れる順を変えても同じ結果）。
  - `laneStore.test.ts`: 2 本を届け出ると −4、4。片方を `null` にすると、残りは 0。同じ値をもう一度届け出ても、知らせが飛ばない。
  - `Diagram.test.tsx`: 同じ 2 つの箱の間の、反対側の端子どうしの線 2 本の `path` が、違う x の縦の線分を持つ。
- [ ] **Step 2: 落ちることを確かめる** — `cd web && npx vitest run src/places/diagram`
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる**（`npx vitest run`、`npx tsc --noEmit`、lint）
- [ ] **Step 5: 画像で確かめる** — 手元の環境で、同じ 2 つの箱の間に線を 3 本つないだ結線図を、Playwright で撮って、報告に道を書く。
- [ ] **Step 6: コミット** — `feat(web): 結線図の、重なる線を、自動でずらす`

### Task 3: 画面 — 線のハンドルで、引っ張る

**Files:**
- Modify: `web/src/places/diagram/CableEdge.tsx`、`Diagram.tsx`、`Editor.tsx`、`useDiagramActions.ts`、`diagramApi.ts`、`model.ts`、`SelectionPanel.tsx`、`web/src/index.css`
- Test: それぞれの `*.test.ts(x)`、`web/e2e/` に 1 本

**Interfaces:**
- Consumes: Task 1 の API と `Graph.diagram_lines`、Task 2 の `mainVertical`・`shiftRoute`・`useLane`。
- Produces:
  - `model.ts`: `Line` に `shift: number`（その図の、その線のずれ。無ければ 0）。`toDiagram(graph, diagramId)` が、`diagram_lines` のうち、`diagram_id` がその図で、`connection_id` が線の `connectionIds` のどれかに合う行の `dx` を入れる（2 つ合えば、`connectionIds` の先のもの）。
  - `diagramApi.ts`: `saveLineShift(diagramId: number, connectionId: number, dx: number): Promise<void>`。
  - `useDiagramActions.ts`: `shiftLine(line: Line, dx: number): Promise<Outcome>` — `line.connectionIds[0]` で保存する。`line.connectionIds` の残りに行があれば、同じ本文で `dx` 0 にして消す。先に graph の控えを書き替え（すぐ動いて見える）、失敗したら戻す。`dx` は −2000〜2000 に収め、整数に丸める。
  - `CableEdge.tsx`: 描く通り道は `shiftRoute(route, lane + shift)`。選んでいる線（`data.grab`）で、縦の線分があるとき、その中ほどに、ハンドルを出す。
- ハンドル: `role="slider"`、名前「線の位置」、`aria-valuenow` はずれ、`aria-valuemin` −2000、`aria-valuemax` 2000、`aria-orientation="horizontal"`。当たりは 44 px、見た目は小さな縦長のつまみ（掴む所の印と同じ色）。クラスに `nodrag nopan`。
  - ポインタ: 押して左右に動かす間は、手元の値で描く（図の座標に直す。倍率で割る）。離したら `shiftLine`。Esc で、動かす前へ戻す。
  - キーボード: ←・→ で 8、Shift を押しながらで 1。Home で 0。離して 400 ms 後に保存（続けて押した分は 1 回にまとめる）。
- `SelectionPanel.tsx`: 線を選んでいて `line.shift !== 0` のとき、ボタン「線の位置を戻す」（`shiftLine(line, 0)`）。

- [ ] **Step 1: 落ちるテストを書く**
  - `model.test.ts`: `diagram_lines` の行が、その図のその線の `shift` に入る／別の図の行は入らない／ケーブルの線は、2 つの結線のどちらの行でも入る。
  - `useDiagramActions.test.tsx`: `shiftLine` が、`PUT /diagrams/{id}/lines` に `{lines:[{connection_id, dx}]}` を送る／先に控えが替わる／失敗で戻る／2500 は 2000 に収まる。
  - `Diagram.test.tsx`: 選んだ線に `slider`「線の位置」が出る／まっすぐな線には出ない／→ を 2 回で `aria-valuenow` が 16、少し後に 1 回だけ保存／Home で 0。
  - `SelectionPanel.test.tsx`: `shift` が 0 でないときだけ「線の位置を戻す」。
  - e2e: 線を選ぶ → ハンドルを → で動かす → 読み込み直しても、`aria-valuenow` が同じ。
- [ ] **Step 2: 落ちることを確かめる**
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる**（vitest、tsc、lint、`scripts/check-bundle.sh` の数字を報告に書く）
- [ ] **Step 5: 画像で確かめる** — ハンドルの出た線、引っ張った後の線を撮る（明るい配色と暗い配色）。
- [ ] **Step 6: コミット** — `feat(web): 結線図の線を、ハンドルで引っ張る`

### Task 4: 画面 — 一覧の直し（まとめて載せるをなくす、文を詳細へ、家具の一覧）

**Files:**
- Delete: `web/src/places/diagram/RoomPutOn.tsx`（と、そのテスト、使われなくなる CSS・関数）
- Modify: `web/src/places/diagram/DiagramListTab.tsx`、`Editor.tsx`、`web/src/places/listRows.ts`、`web/src/places/workspace/ItemList.tsx`、`web/src/places/workspace/ItemDetail.tsx`（か、詳細の中身を作っている所）、`web/src/places/plan/PlanListTab.tsx`、`PlanEditor.tsx`、`PlanSelectionTab.tsx`、`web/src/index.css`
- Create: `web/src/places/plan/FurnitureList.tsx`
- Test: それぞれの `*.test.ts(x)`、e2e の、まとめて載せるを使っている所

**Interfaces:**
- 「部屋の実物をまとめて載せる」の節を、なくす。使われなくなった props（`off`、`putOn` など、ほかで使っていないもの）も消す。
- `ItemList`: 行の小さな文（`row.note`）を、見える所に出さない。薄い行（`!row.shown`）の文は、読み上げだけに残す（`visually-hidden`。行の名前のボタンの中）。
- 詳細: 実物を選んだとき、その実物の `note`（結線図なら「この図にありません」など、配置図なら位置の文・「○○にあります」・「どの部屋にもありません」）を、名前のすぐ下に出す。すでに同じ中身が詳細にあるなら、重ねて出さない。
- `FurnitureList`: props `{ furniture: Furniture[]; selectedId: number | null; onSelect: (id: number) => void }`。見出し「家具」。行は、名前（押すと選ぶ。`aria-current`）と、大きさ「幅 × 奥行き cm」。並びは名前の順（`localeCompare('ja')`）。無いときは「家具は、まだありません」。選んでいる行が変わったら、見える所へ寄せる（`ItemList` と同じ）。見た目は `ItemList` の行と揃える。
- `PlanListTab`: 実物の表の下に `FurnitureList`（この部屋の家具）、その下に「家具を足す」の折りたたみ。配置図の「家具を足す」の、同じ名前のボタンが 2 つ並ぶ件（台帳に送ってある）は、ここで 1 つにできるなら直す。
- 家具を一覧で選ぶと、図でも選ばれ、詳細に出る（いまの、図で選んだときと同じ道）。狭い幅では、選んだら「詳細」へ移る動きを、実物の行と同じにする。

- [ ] **Step 1: 落ちるテストを書く**
  - `DiagramListTab`／`Editor.test.tsx`: 「部屋の実物をまとめて載せる」が無い。
  - `ItemList.test.tsx`: 文が見える所に無い／薄い行の名前のボタンの、読み上げの名前に、理由が入る。
  - 詳細のテスト: 配置図で、置いてある実物を選ぶと位置の文、ほかの部屋の実物を選ぶと「○○にあります」。
  - `FurnitureList.test.tsx`: 名前の順／押すと `onSelect(id)`／選んでいる行に `aria-current="true"`／空の文。
  - `PlanEditor.test.tsx`: 一覧の家具の名前を押すと、詳細に、その家具のフォームが出る。
- [ ] **Step 2: 落ちることを確かめる**
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる**（vitest、tsc、lint、e2e のうち関わるもの、`check-bundle.sh` の数字）
- [ ] **Step 5: 画像で確かめる** — 結線図の一覧、配置図の一覧（家具あり・なし）、詳細の文。広い幅と狭い幅。
- [ ] **Step 6: コミット** — `feat(web): 一覧から、まとめて載せるをなくし、家具の一覧を足す`

### Task 5: 画面 — フォームの並び、一覧と詳細の区切り、パネルの開け閉め

**Files:**
- Modify: `web/src/places/workspace/NameForm.tsx`、`web/src/places/plan/FurnitureForm.tsx`、`web/src/places/workspace/SidePanel.tsx`、`web/src/places/workspace/Splitter.tsx`、`web/src/index.css`
- Test: `NameForm`・`FurnitureForm.test.tsx`・`SidePanel.test.tsx`、e2e の、パネルの開け閉めを名前で探している所

**Interfaces:**
- フォーム（部屋を足す・直す、家具を足す・直す）: 名前の欄は、1 行いっぱいの幅。次の行に、幅と奥行きを、同じ幅で横に並べる。ほかの欄（家具の高さなど）は、その下。パネルがいちばん狭い幅でも、2 つが 1 行に収まる（収まらないときだけ折り返す）。
- 一覧と詳細の区切り（広い幅）:
  - 境目（`Splitter` の横向き）に、いつも見える線と、真ん中のつまみ（短い横棒）。ホバー・焦点・引いている間は、いまどおり強める。
  - 下の段のいちばん上に、見出し「詳細」の帯（上の段の「一覧」の見出しと同じ見た目・同じ要素の段）。何も選んでいないときも出す。下の段の `aria-label` は、見出しへの `aria-labelledby` に替える。狭い幅（タブ）では、帯を出さない。
- パネルの開け閉め（広い幅）: ボタンは、開いていても、たたんでいても、画面の左下の同じ位置（パネルの中身や図の操作に重ならない）。アイコンだけ（`showLabel` をやめる）。名前「パネルをたたむ」「パネルを開く」は、読み上げとツールチップに残す。`aria-expanded` は、いまどおり。DOM の順は、いまどおり（中身の後）。狭い幅は変えない。

- [ ] **Step 1: 落ちるテストを書く**
  - `SidePanel.test.tsx`: 広い幅で、見出し「詳細」（何も選んでいなくても）／下の段が、その見出しで名前が付く／狭い幅では、見出し「詳細」が無い／開け閉めのボタンに、見える文字が無く、名前はある。
  - フォーム: 欄の順が、名前 → 幅 → 奥行き（DOM の順）。
  - e2e: 広い幅で、開いたときとたたんだときの、ボタンの位置（`boundingBox`）が同じ。
- [ ] **Step 2: 落ちることを確かめる**
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる**（vitest、tsc、lint、`scripts/test.sh` の全体を 1 回、`EXIT=` と件数を報告に書く）
- [ ] **Step 5: 画像で確かめる** — フォーム 4 つ、区切り（選んでいる・いない）、ボタン（開いた・たたんだ）。明るい配色と暗い配色、いちばん狭いパネルの幅でも。
- [ ] **Step 6: コミット** — `feat(web): フォームの並び、一覧と詳細の区切り、パネルの開け閉めを直す`

---

## 終わりに（進行役）

- 全体の見直し、`scripts/rehearse-deploy.sh`（ログの `EXIT=` を見る）、実名の検査。
- push と、確認用の環境へのデプロイは、利用者の承認の後。
