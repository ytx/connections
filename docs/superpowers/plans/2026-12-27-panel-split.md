# 左のパネルと帯の直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 区切り 9 を確認用の環境で使った利用者の要望（2026-12-27）を入れる。帯の見た目を軽くし、「管理」をモーダルへ移し、左のパネルを上（一覧｜足す）と下（詳細）に分け、幅と境目をドラッグで変えられるようにする。

**Architecture:** 画面だけの変更（API とテーブルは変えない）。`SidePanel` を、上の段（タブ 2 つ）と下の段（詳細）を持つ形に作り替え、狭い画面では、これまでどおり 1 つずつ見せる 3 つのタブにする。大きさは、小さな hook（`useResize`）が `localStorage` に覚える。「管理」は、場所のモーダルと同じ作りのモーダル（`?m=manage`）にする。

**Tech Stack:** React 19、React Router、TanStack Query、素の CSS（`web/src/index.css`）、`lucide-react`（`web/src/ui/icons.ts` 経由）、Vitest、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md` の 5.14 節「左のパネルと帯の直し」（5.12 節のパネルの細部は、そこで替わる所を除いて、そのまま）。

**ブランチ:** `feat/app-shell`（区切り 9 の続き。main にはまだ入れていない）。

## Global Constraints

- 文、コメント、コミットの文は日本語。コミットは `feat/app-shell` に、`git add` はファイルの名前を指定して（`git add -A`、`git add .` を使わない）。
- 触れない・開かない：`.env.*`、`.private-names`、`articles/`、`work/`、`system-support-*`。push、デプロイ、main へのマージはしない。
- API とテーブルは変えない。Composer と npm の依存は足さない。
- 最初に読み込む JavaScript の上限は 111,000 バイト（`scripts/check-bundle.sh`）。上げない。超えたら止まって報告する。
- 色だけで伝えない。文字と地の比は 4.5 以上、線は 3 以上（`web/src/app/contrast.test.ts`）。押せる大きさは、狭い画面で 44 px 以上。
- アイコンは `web/src/ui/icons.ts` から。アイコンだけのボタンは `IconButton`（`aria-label` と `title`）。
- 幅 768 px 未満が「狭い画面」（`useSheet`）。
- 覚えるキー：`cx.panel`（`open`／`closed`。これまでどおり）、`cx.panel.w`（px の整数）、`cx.panel.split`（0.2〜0.8）。
- モーダルは `useModal`（`?m=`）と `Modal` を使う。2 つ重ねない。
- この機械では、php と composer は Docker の中だけ。`docker compose` には `--env-file .env.dev`。`scripts/test.sh` は、同時に 2 つ走らせない・外から止めない。voicevox に触れない。
- 画面を変えた Task は、1280 px と 390 px、明るい・暗い配色の画像を撮り、自分で開いて確かめてから報告する。

## Review Focus

1. **覚えた幅が、いまの画面に収まらない**（広い画面で 800 px にして、狭い窓で開く）：その場で範囲に収め、図が見えなくならない。覚えた値は書き換えない。→ Task 4。
2. **`localStorage` の値が壊れている・読めない**（`cx.panel.w` が `abc`、負の数、`cx.panel.split` が 5）：最初の値（360 px、0.5）で開く。→ Task 4。
3. **詳細に書きかけがあるまま、一覧で別の行を選ぶ・タブを替える・幅をまたぐ**：これまでの動き（選び直すと、その内容に替わる。タブや幅では消えない）を保つ。→ Task 3。
4. **管理のモーダルで、いま見ている図・部屋を消す。最後の 1 つを消す**：残りの先頭へ移り、モーダルは開いたまま。0 個になったら、図の所は「まだありません」。別の画面で消されていた（404）ときも、落ちない。→ Task 2。
5. **狭い画面で、パネルを閉じたまま図の上で選ぶ／一覧で名前を押す**：「詳細」が開く。選んだものが、パネルに隠れない（5.12 節）。→ Task 3、Task 5。

---

### Task 1: 帯の見た目

**Files:**
- Modify: `web/src/index.css`（帯の所）、`web/src/app/Logo.tsx`、ロゴの SVG（`web/` の中の置き場。`Logo.tsx` から辿る）
- Test: `web/src/app/Logo.test.tsx`、`web/src/places/workspace/TopBar.test.tsx`（要る分だけ）

**Interfaces:** なし（見た目だけ）。

- [ ] **Step 1:** いまの帯を、1280 px と 390 px、明るい・暗いで撮る（before）。
- [ ] **Step 2:** ロゴの周りの余白を取る。帯の左の端と、ロゴの間の余白を 0 にし、ロゴは帯の高さに収める（上下の余白も取る）。SVG の `viewBox` の中に余白があれば、絵の外形に合わせて詰める（`work/` の元の素材は触らない。`web/` の中に写したものを直す）。狭い画面の印（アイコン）も同じ。帯の右の端（アバター）の余白は変えない。
- [ ] **Step 3:** 場所の名前のボタン、図や部屋を選ぶメニューのボタン（`.pick-menu` のボタン）、絞り込みのボタン（`.filter-menu`）の、枠の線を取る（`border` を透明か無しに。大きさが変わって帯ががたつかないように）。重ねたとき・焦点のとき（`:hover`、`:focus-visible`）に薄い地。焦点の輪は残す。絞っているとき（`data-active`）は、薄い地と、仲間の名前と、印（いまの `.pick-menu-dot`）。枠の色には頼らない。「結線図」「配置図」の切り替えは変えない。
- [ ] **Step 4:** 場所の名前（`.app-bar-place-name`）と、メニューのいまの名前（`.pick-menu-current`）を、ふつうの太さ（`font-weight: 400`）にする。メニューを開いた中の、いまの項目の太字は、✓ があるので、同じくふつうの太さにそろえる。
- [ ] **Step 5:** `cd web && npm test -- --run` が通る。after の画像を撮り、開いて確かめる（枠が消えた、ロゴが端に付いた、帯の高さが変わっていない、暗い配色でも読める）。
- [ ] **Step 6:** コミット（`style(web): 帯のロゴの余白と、ボタンの枠・太字を取る`）。

### Task 2: 「管理」をモーダルへ

**Files:**
- Create: `web/src/places/ManageModal.tsx`、`web/src/places/ManageModal.test.tsx`
- Modify: `web/src/app/useModal.ts`（`manage` を足す）、モーダルを描く所（`places` のモーダルを描いている所と同じ場所）、`web/src/places/workspace/PickMenu.tsx`、`TopBar.tsx`、`usePanel.ts`、`SidePanel.tsx`（`manage` のタブを外す）、`web/src/places/DiagramPage.tsx`、`web/src/places/plan/PlanPage.tsx`（か、タブを組み立てている所）
- Delete: `web/src/places/diagram/DiagramManageTab.tsx`、`web/src/places/plan/PlanManageTab.tsx`、`web/src/places/workspace/ManageList.tsx`（使う所が無くなったら。中のフォーム（`NameForm`、`RoomForm`）は、モーダルで使い回す）
- Test: `useModal.test.tsx`、`TopBar.test.tsx`、`usePanel.test.tsx`、`SidePanel.test.tsx`、e2e の「管理」を使っている所

**Interfaces:**
- Produces: `useModal` の種類に `{ kind: 'manage' }`（URL は `?m=manage`）。`PanelTabId = 'selection' | 'list' | 'add'`。
- Produces: `PickMenu` の新しい任意の props `footer?: { text: string; onSelect: () => void }`（一覧の最後に、区切り線と、ボタン 1 つ。押すと、メニューを閉じてから `onSelect`）。
- Produces: `<ManageModal placeId view="diagram"|"plan" currentId={number|null} />`（遅れて読み込む。図のチャンクに入れてよい）。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - `useModal.test.tsx`：`open({kind:'manage'})` で `?m=manage`、`?m=manage` を読むと `{kind:'manage'}`。
  - `TopBar.test.tsx`：結線図のメニューの最後に「結線図を管理…」、配置図では「部屋を管理…」。押すと `?m=manage`。図が 0 個でも、メニューが出て、項目は「管理…」だけ。
  - `ManageModal.test.tsx`（結線図と部屋の両方）：全部の行が並ぶ／名前を押すと、そこへ移って閉じる／名前を変える（部屋は大きさも）／消す前に確かめ、消すと行が減る／いま見ているものを消すと、残りの先頭へ移り、開いたまま／最後の 1 つを消すと、入口へ移り、開いたまま（行は 0、「足す」の欄は使える）／足すと、そこへ移って閉じる／404 のとき、落ちずに一覧を読み直す。
  - `usePanel.test.tsx`、`SidePanel.test.tsx`：タブは 3 つ（`manage` が無い）。
- [ ] **Step 2: 実装**
  - モーダルの見出しは「結線図を管理」／「部屋を管理」。行の並びと操作は、`PlacesModal` に合わせる（鉛筆＝変える、ごみ箱＝消す、下に「足す」）。消す前の確かめの文は、いまの `DiagramManageTab`／`PlanManageTab` の文をそのまま使う。書きかけがあるときの閉じる前の確かめは、`PlacesModal` と同じ道（`modalClose.ts`）。
  - 送る処理（作る、変える、消す、消した後の graph の直し、別の画面で消されていたときの道）は、いまのタブが使っている関数を、そのまま使う（作り直さない）。
  - 図や部屋が 1 つも無いときの画面：これまで「管理」のタブを開いていた所を、図の所の「まだありません」と、ボタン（「結線図を作る」／「部屋を作る」。押すと `?m=manage`）に替える。
  - 「選択」のタブの、何も選んでいないときの中身（図の名前、部屋の大きさ）は、この Task では触らない（Task 3）。
- [ ] **Step 3:** `cd web && npm test -- --run`、`npm run build`、`scripts/check-bundle.sh` が通る。e2e の「管理」のタブを使っている所を、モーダルの道に直す（e2e は `scripts/test.sh` の中で走る。報告に、直した spec の名前を書く）。
- [ ] **Step 4:** 画像（メニューを開いた所、モーダル、0 個の画面。1280 と 390）。
- [ ] **Step 5:** コミット（`feat(web): 結線図と部屋の管理を、モーダルへ移す`）。

### Task 3: パネルを上と下に分ける

**Files:**
- Modify: `web/src/places/workspace/SidePanel.tsx`、`usePanel.ts`、`Workspace.tsx`、`BottomBar.tsx`（コメント）、`web/src/index.css`、`web/src/places/diagram/DiagramSelectionTab.tsx`、`web/src/places/plan/PlanSelectionTab.tsx`、タブを組み立てている所
- Test: `SidePanel.test.tsx`、`usePanel.test.tsx`、`BottomBar.test.tsx`、選択の動きのテスト（`DiagramPage.selection.test.tsx`、`PlanPanel.test.tsx` など）、e2e

**Interfaces:**
- Consumes: Task 2 の `PanelTabId = 'selection' | 'list' | 'add'`。
- Produces: `PanelTab` はそのまま（`{id, label, content}`）。`selection` の `label` は「詳細」。`SidePanel` は、広い画面では `list`・`add` をタブに、`selection` を下の段に描く。狭い画面では、3 つともタブ（並びは 一覧、足す、詳細）。
- Produces: `usePanel()` の返す値に `upper: 'list' | 'add'`（広い画面の上の段のタブ）を足すか、`tab` を幅ごとに解釈する。どちらでもよいが、**幅をまたいでも、上の段のタブと、狭い画面のタブは、それぞれ保つ**。`reveal('selection')` は、広い画面では「たたんであれば開く」だけ（上の段は変えない）、狭い画面では「詳細」に切り替えて開く。`reveal('add')`（古い URL から）は、どちらの幅でも「足す」。
- Produces: 下の段の入れ物の class は `side-panel-detail`、上の段は `side-panel-upper`（Task 4 が、この 2 つの間に境目を置く）。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - 広い画面：tablist のタブは「一覧」「足す」の 2 つ。「詳細」は、名前「詳細」のまとまり（`role="region"` か `aria-label` の付いた `section`）として、どちらのタブでも出ている。
  - 何も選んでいないとき、詳細のまとまりは空（図の名前・部屋の大きさを出さない。まとまり自体は、境目のために残してよい）。
  - 図で選ぶ／一覧で選ぶと、詳細に内容が出る。上の段のタブは変わらない。たたんであれば開く。
  - 狭い画面：タブは「一覧」「足す」「詳細」。選ぶと「詳細」に切り替わって開く。開いているタブをもう一度押すと閉じる（いまの動き）。
  - 幅をまたぐ：書きかけ（詳細の名前の欄）が消えない。上の段のタブを保つ。
  - 詳細に書きかけがあるまま、一覧で別の行を選ぶと、新しい行の内容に替わる（いまの動きのまま）。
- [ ] **Step 2: 実装**
  - 広い画面の並び（DOM＝Tab の順）：タブの並び → 上の段の中身 → 下の段（詳細）→ たたむボタン。見た目は、上の段と下の段を縦に並べ、それぞれの中で巻く（`overflow: auto`）。高さの分け方は、この Task では半々の固定（Task 4 でドラッグ）。
  - 中身は、これまでどおり、一度見せたものを隠したまま残す（`Activity`）。幅をまたいでも、作り直さない。
  - 何も選んでいないときの「選択」の中身（図そのものの内容）を、取る。そこにあった操作で、ほかに入口が無いものが残らないか確かめる（図の名前を変える・部屋の大きさは、Task 2 のモーダルにある。それ以外があれば、報告に書く）。
  - 狭い画面の、パネルの上の端の 1 行（タブの名前と ×）は、残す。
  - 起動のときのタブ：広い画面の上の段は「一覧」。狭い画面は「一覧」（閉じた形。これまでの「選択」から変える。何も選んでいないと「詳細」は空のため）。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。e2e の、タブの名前「選択」「管理」に頼っている所を直す。
- [ ] **Step 4:** 画像（選んでいない／選んだ、結線図と配置図、1280 と 390、明るい・暗い）。
- [ ] **Step 5:** コミット（`feat(web): 左のパネルを、一覧・足すと、詳細に分ける`）。

### Task 4: 幅と境目のドラッグ

**Files:**
- Create: `web/src/places/workspace/useResize.ts`、`useResize.test.tsx`、`web/src/places/workspace/Splitter.tsx`、`Splitter.test.tsx`
- Modify: `SidePanel.tsx`、`Workspace.tsx`、`web/src/index.css`

**Interfaces:**
- Consumes: Task 3 の `side-panel-upper`、`side-panel-detail`。
- Produces:
  ```ts
  // 覚える大きさ。key は localStorage のキー。読めない・範囲の外の値は initial
  export function useStoredSize(key: string, initial: number, valid: (n: number) => boolean): [number, (n: number) => void]
  // 範囲に収める（覚えた値は変えない。描くときに使う）
  export function clamp(n: number, min: number, max: number): number
  ```
  ```tsx
  // 境目。orientation="vertical" は左右に引く（パネルの幅）、"horizontal" は上下に引く（段の分け方）
  <Splitter orientation label value min max step onChange onReset />
  ```
  `role="separator"`、`tabIndex=0`、`aria-orientation`、`aria-valuenow`／`min`／`max`、`aria-label`。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - `useStoredSize`：値が無い → initial。`abc`・負の数・範囲の外 → initial。書くと `localStorage` に入る。`localStorage` が投げても落ちない。
  - `Splitter`：pointerdown → pointermove → pointerup で `onChange`（動いた分）。矢印キーで `step` ずつ（縦の境目は ←→、横の境目は ↑↓）。Home・End で端。ダブルクリックで `onReset`。`min`・`max` を超えない。
  - `SidePanel`／`Workspace`：`cx.panel.w=500` で開くと、パネルの幅が 500 px（style か CSS 変数で確かめる）。`cx.panel.w=5000` は 360。窓の幅 800 px で `cx.panel.w=700` → 480（6 割）に収め、`localStorage` は 700 のまま。`cx.panel.split=0.3` で、上の段が 3 割。狭い画面では、境目を描かない。たたんでいるときも、幅の境目を描かない。
- [ ] **Step 2: 実装**
  - 幅：240 px 〜 窓の幅の 6 割、最初は 360、step 16。`.workspace-body` に CSS 変数（`--panel-w`）で渡す。境目は、パネルの右の端（幅 6 px ほどの当たり。見た目は、いまの区切りの線。重ねる・焦点・引いている間は `--accent`）。
  - 上下：0.2 〜 0.8、最初は 0.5、step は、パネルの高さに対する 16 px 分。上の段の `flex-basis` を割合で。
  - 引いている間は、`setPointerCapture`。文字が選ばれないように（`user-select: none`）、カーソルは `col-resize`／`row-resize`。`touch-action: none`。
  - 図（React Flow）は、枠の大きさの変化に、これまでどおり従う（倍率と位置は変えない。収め直さない）。引いている間に重くなるなら、引いている間は CSS 変数だけを書き、離したときに state と `localStorage` に書く。
  - 窓の大きさが変わったら、収め直す（覚えた値は変えない）。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。e2e を 1 本足す（境目を引くと幅が変わり、読み込み直しても同じ。キーボードでも動く）。
- [ ] **Step 4:** 画像（幅を広げた／狭めた、上下を変えた。1280、明るい・暗い）。
- [ ] **Step 5:** コミット（`feat(web): パネルの幅と、上下の境目を、ドラッグで変えられるようにする`）。

### Task 5: 一覧の並びと選び方

**Files:**
- Modify: `web/src/places/diagram/DiagramListTab.tsx`、`ConnectionList.tsx`、結線図の実物の一覧の部品、`web/src/places/plan/PlanListTab.tsx`、`PlanList.tsx`、`web/src/ui/icons.ts`、`web/src/index.css`
- Test: `ConnectionList.test.tsx`、`PlanList.test.tsx`、`DiagramPage.selection.test.tsx`、`web/src/test/names.ts` を使うテスト、e2e

**Interfaces:**
- Consumes: Task 3 の「選ぶと詳細に出る」。
- Produces: `icons.ts` に `IconDetach`（実物を図から外す。lucide の `SquareMinus` か、それに近い「−」の形）と `IconUnlink`（結線を外す。lucide の `Unlink`）。すでに近いものがあれば、それを使い、足さない。

- [ ] **Step 1: テストを書く（落ちることを確かめる）**
  - 結線図の一覧：見出しの順が、実物 → 結線（警告など、ほかの並びは、いまの位置のまま）。配置図の一覧も、実物（と家具）→ 結線・距離の順になっているか確かめ、違えば合わせる。
  - 行の名前がボタンで、押すと選ばれる（図でも選ばれ、詳細に出る）。行の「選ぶ」という名前のボタン（矢印）は無い。
  - 選んでいる行に `aria-current="true"`。もう一度押しても、選んだまま。
  - 「外す」は、アイコンだけのボタン（名前は、いまの文のまま。例「◯◯を図から外す」。同じ画面で名前が重ならない：`expectUniqueNames`）。
  - 狭い画面で、名前を押すと「詳細」に切り替わる。
- [ ] **Step 2: 実装**
  - 名前のボタンは、行の幅いっぱいに押せる（左寄せの文。下線なし。重ねると薄い地）。長い名前は「…」で切り、`title` に全文。
  - 選んでいる行：薄い地（`--brand` の `color-mix`）と、左の端の印（幅 3 px の線。色だけにしないため、`aria-current` と合わせる）。
  - 行の右に、外すのアイコン（36 px。狭い画面では 44 px）。消す（ごみ箱）が一覧にあれば、形を変えない。
  - 「選ぶのをやめる」は、詳細の中に、いまのまま残す。
- [ ] **Step 3:** `npm test -- --run`、`npm run build`、`scripts/check-bundle.sh`。e2e の、行の「選ぶ」を押している所を、名前を押す形に直す。
- [ ] **Step 4:** 画像（一覧、選んだ行。結線図と配置図。1280 と 390、明るい・暗い）。
- [ ] **Step 5:** コミット（`feat(web): 一覧は実物を先に、名前を押して選ぶ。外すはアイコンに`）。

### Task 6: 全体の見直し、確認用の環境、記録

- [ ] **Step 1:** ブランチ全体（この計画の分）の見直し（`superpowers:subagent-driven-development` の final-review）。
- [ ] **Step 2:** `scripts/test.sh` と `scripts/rehearse-deploy.sh` が、終了コード 0。実名の検査（`.private-names` の件数だけ）。
- [ ] **Step 3:** 利用者の承認を得て、push、CI、確認用の環境へデプロイ。見てもらう点を渡す。
- [ ] **Step 4:** 記録（区切り 9 の計画の Task 10 Step 6 を、ここでまとめて行う）：設計書 9.3 に実測、`docs/journal/09-app-shell.md`、`articles/09-app-shell.md`（Git 管理外）、CLAUDE.md の「文書」に計画 2 つを足し、区切りの番号とブランチの例を直す。
- [ ] **Step 5:** main へのマージの承認を尋ねる（本番には出さない）。台帳の `Ruling:` を、全件、代償と一緒に伝える（区切り 9 の台帳の分も）。
