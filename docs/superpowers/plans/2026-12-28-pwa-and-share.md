# 区切り 13: PWA と公開リンク Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 場所ごとの読み取り専用の公開リンクと、ホーム画面に置ける PWA（通信がないときは、最後に取得した内容を読み取り専用で出す）を作る。

**Architecture:** 図の画面に「読み取り専用」の形を 1 つ作り（React の context 1 つ）、公開の画面と、通信がないときの両方で使う。公開の画面は、`/s/{合言葉}` の別の道で、後から読み込む塊。中身は `GET /api/shared/{token}`（graph と同じ形）から読み、いまの `Editor`・`PlanEditor` をそのまま載せる。PWA は `vite-plugin-pwa` の `injectManifest`（自分で書く `sw.ts`）。Service Worker は、画面のファイルを端末に残し、API は 3 つの GET だけを「先にサーバ、届かなければ控え」で返す。控えを返したことは、応答のヘッダで画面に伝える。

**Tech Stack:** PHP 8.3〜8.5（素）、MySQL 8.4、React 19 + TypeScript、Vite 8、`vite-plugin-pwa` 2（`workbox-precaching`）、TanStack Query 5、Vitest、PHPUnit、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md` の 5.19 節（5.9・5.10 を細かく決めたもの）。

**Branch:** `feat/pwa-and-share`

## Global Constraints

- `CLAUDE.md` の Global Constraints の全部（秘密の値・実名を書かない、`Authorization` ヘッダを使わない、PHP の設定を `.htaccess` に書かない、ほか）。
- 最初に読み込む JavaScript は、gzip で 111,000 バイトまで（`scripts/check-bundle.sh`。いま 110,430）。**上限を上げない。**どの Task も、終わりに `pnpm --dir web build && scripts/check-bundle.sh` の値を報告に書く。超えたら、止まって報告する。
- 入口（`main.tsx`、`App.tsx`、`AppShell`、`MainMenu`、`api/client.ts`、`app/queryClient.ts`）に足してよいのは、各 Task の Interfaces に「入口」と書いたものだけ。ほかは、後から読み込む塊に置く。
- 公開の API の応答に入れないもの: 持ち主を示すもの、定義のメモ・購入リンク・マニュアルリンク、定義の公開の状態、ほかの場所。合言葉を、ログ・エラーの応答に書かない。
- 合言葉が、形が違う・無い・無効にされた、は、どれも同じ 404（本文も同じ）。ほかの人の場所への操作も 404。
- 端末に残す API の応答は、`GET /api/me`、`GET /api/places`、`GET /api/places/{id}/graph` の 3 つだけ。
- 読み取り専用の形では、開いただけ・選んだだけ・図を動かしただけでは、書き込みの要求（GET 以外）を 1 つも送らない。
- 新しい版を、自動で読み込み直さない。
- 開発用のサーバ（`scripts/dev.sh`）では、Service Worker を動かさない。
- 色だけで伝えない。動きは `prefers-reduced-motion` に従う。押せる所は 44 px 以上の当たり。文は日本語で、実装の言葉（token、cache、Service Worker など）を、利用者に見える文に出さない。
- `git add` は、ファイルの名前を指定する。`work/`、`system-support-*`、`articles/` をコミットしない。
- テストから、本物の Claude の API を呼ばない。`scripts/test.sh` を同時に 2 つ走らせない。
- ライブラリの使い方（`vite-plugin-pwa`、`workbox-precaching`）は、入れた版の文書と型定義で確かめてから書く。記憶で書かない。

## Review Focus

1. 公開の応答と画面から、持ち主・メモ・リンク・ほかの場所が漏れない。鍵を持つ人が開いても、公開の画面は `/api/me` などの、鍵を使う API を呼ばない。
2. 読み取り専用の形で、図を開く・収める・選ぶ・切り替えるだけで、位置の保存や、最後に開いた図の書き込み（サーバへの）が飛ばない。
3. 鍵が替わった（消した、復元した、退会した、サーバが 401 を返した）後に、前の人の控えが出ない。
4. Service Worker が、3 つの GET のほか（復元用のキー、GET 以外、`/api/shared/…`）に触らない。デプロイの途中や、古い版の画面が開いたままのときに、無いファイルを指して白い画面にならない。
5. ブラウザが「オフライン」と言っているとき（`navigator.onLine` が false）でも、問い合わせが控えまで届く。通信が戻ると、読み取り専用が解ける。

---

### Task 1: 入口を減らす

**Files:**
- Create: `web/src/app/modalStack.ts`（`useModal.ts` から `isStacked`・`lastStackedFrom` を移す）
- Modify: `web/src/app/useModal.ts`、それを使う `definitions/DefinitionsModal.tsx`・`definitions/DefinitionPage.tsx`・`definitions/behindNotice.ts`、`web/src/ui/icons.ts` と入口の部品（同じ意味のアイコンを 1 つに寄せる）

**Interfaces:**
- Produces: 入口が、いまより 280 バイト以上小さい（110,150 以下）。動きは変えない。

- [ ] **Step 1:** `pnpm --dir web build && scripts/check-bundle.sh` で、いまの値を控える。
- [ ] **Step 2:** `isStacked`・`lastStackedFrom` を `app/modalStack.ts` へ移し、入口の側（`AppShell`、`MainMenu`、`routes.tsx`、`App.tsx`）から、それらへの参照が残らないことを確かめる。あれば、後から読み込む側へ寄せる。
- [ ] **Step 3:** 入口で使うアイコン（`ui/icons.ts` から入口の部品が読むもの）を数え、同じ意味で 2 つ使っているものを 1 つに寄せる。見た目が変わるものは、変える前と後を報告に書く。
- [ ] **Step 4:** `pnpm --dir web test`、ビルドと `check-bundle.sh`。110,150 以下でなければ、ほかに入口から外せるものを探す（探した所と、減った量を報告に書く）。届かなくても、ここで止まらず、届いた値を報告する。
- [ ] **Step 5:** コミット `perf(web): 入口を減らす（モーダルの重なりの部分を外へ、アイコンを寄せる）`

### Task 2: API — 公開リンク

**Files:**
- Create: `api/migrations/0032_add_share_token_to_places.sql`、`api/src/Places/ShareController.php`、`api/src/Places/ShareToken.php`
- Modify: `api/src/Places/Places.php`、`api/src/Places/PlaceController.php`（一覧に `share_token`）、`api/src/Places/Graph.php`、`api/src/Kernel.php`
- Modify: `web/src/places/placeTypes.ts`（場所の型）と、場所の一覧の作り物を持つテストの土台、`e2e/tests/fixtures.ts`
- Test: `api/tests/Places/ShareTest.php`、いまの場所の一覧のテスト

**Interfaces:**
- Produces（テーブル）: `places.share_token CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL`、`UNIQUE KEY uq_places_share_token (share_token)`。
- Produces（PHP）: `ShareToken::make(): string`（`random_bytes(24)` を base64url に。32 文字、`[A-Za-z0-9_-]`）、`ShareToken::isValid(string): bool`（ちょうど 32 文字で、その字だけ）。`Places::share(int $placeId, int $ownerId): ?string`（場所の行を `FOR UPDATE`、新しい合言葉を書いて返す。自分の場所でなければ null）、`Places::unshare(int $placeId, int $ownerId): bool`、`Graph::loadShared(string $token): ?array`（`load` と同じ形。1 つのトランザクションの中で読む）。
- Produces（API）:
  - `PUT /api/places/{id}/share`（本文なし。鍵が要る。CSRF のヘッダが要る）→ 200 `{"token":"…"}`。いつも新しい合言葉（前のものは無効）。
  - `DELETE /api/places/{id}/share` → 200 `{"ok":true}`（リンクが無くても 200）。
  - `GET /api/places` の各行に `share_token: string|null`。
  - `GET /api/shared/{token}`（鍵なし）→ 200、本文は `GET /api/places/{id}/graph` と同じキーの組。ヘッダ `X-Robots-Tag: noindex`、`Cache-Control: no-store`。見つからないものは 404 `NOT_FOUND`（いまの、無い経路の 404 と同じ本文）。
- Produces（web の型）: 場所の型に `share_token: string | null`。

- [ ] **Step 1: 落ちるテストを書く** — `ShareTest`:
  - `testShareReturnsTokenOf32UrlSafeChars`、`testShareAgainChangesTokenAndOldOneIs404`、`testUnshareMakesIt404`、`testUnshareWithoutLinkIs200`
  - `testOthersPlaceIs404ForShareAndUnshare`（合言葉も変わらない）、`testShareNeedsKey`（鍵なしは 401）
  - `testSharedBodyHasSameKeysAsGraph`（同じ場所の graph の応答と、キーの組も値も同じ）
  - `testSharedWorksWithoutCookieAndWithSomeoneElsesCookie`
  - `testSharedNeverContainsOwnerOrMemoOrLinks`（応答の文字列に、持ち主の `public_id`、定義の `memo`・`purchase_url`・`manual_url` に入れた目印の文が無い）
  - `testBadShapeUnknownAndDisabledTokensGiveSame404`（31 文字、33 文字、`%`・`.` 入り、知らない 32 文字、無効にした後。状態も本文も同じ）
  - `testSharedHasNoindexAndNoStore`、`testPlaceListCarriesShareToken`（自分のものだけ。無ければ null）
  - `testSharedGoesWhenPlaceDeleted`
  - `testSharedQueryCountDoesNotGrowWithItems`（いまの `GraphEndpointTest` の数え方で、上限は graph と同じ +1 まで）
- [ ] **Step 2:** 走らせて、落ちることを確かめる（`docker compose --env-file .env.dev run --rm api vendor/bin/phpunit --filter ShareTest`。この機械の呼び方は、作業場の `env-notes.md`）。
- [ ] **Step 3:** 実装する。`ShareController` は、合言葉の形を先に確かめ、違えば DB を読まずに 404。エラーログ（`ErrorLog`）に、要求の道をそのまま書いている所があれば、`/shared/` の後ろを伏せる。
- [ ] **Step 4:** PHPUnit の全部が通ること。web の型と土台を直し、`pnpm --dir web test` が通ること。
- [ ] **Step 5:** 設計書 6.6 のロックの順に 1 行足す（「区切り 13 で増えた道」: 公開リンクを作る・無効にするは、場所の行の `FOR UPDATE` → 合言葉の UPDATE。読むほうは、ロックなし）。
- [ ] **Step 6:** コミット `feat(api): 場所の公開リンク（作る、無効にする、鍵なしで読む）`

### Task 3: 読み取り専用の形 — 結線図

**Files:**
- Create: `web/src/places/readOnly.ts`
- Modify: `web/src/places/placePaths.ts`、`web/src/places/diagram/`（`Editor.tsx`、`Diagram.tsx`、`CableEdge.tsx`、`ItemNode.tsx`、`SelectionPanel.tsx`、`DiagramListTab.tsx`、`DiagramSelectionTab.tsx`、`OnOtherDiagram.tsx`）、`web/src/places/workspace/`（`TopBar.tsx`、`BottomBar.tsx`、`ItemList.tsx`、`FrameOnly.tsx`）
- Test: `web/src/places/diagram/Editor.readOnly.test.tsx`、`web/src/places/placePaths.test.tsx`

**Interfaces:**
- Produces: `readOnly.ts` に `ReadOnlyContext`（`createContext(false)`）と `useReadOnly(): boolean`。
- Produces: `placePaths.ts` に `PlaceBaseContext`（`createContext<((placeId: number) => string) | null>(null)`）。`usePlacePaths()` は、context があれば、その返す道を土台にして `…/diagrams/{id}`・`…/plan`・`…/plan/{id}` を作る（無ければ、いまと同じ `/places/{id}…`）。`?only=` の引き継ぎは、いまのまま。
- 読み取り専用のとき（`useReadOnly()` が true）:
  - 図: 箱を動かせない、線を引けない、端を挿し直せない、線のハンドルを出さない、Delete キーで消えない。図を動かす・拡大する・全体を収める・選ぶは、できる。`onMove`（位置の保存）を呼ばない。
  - 一覧: 上の入力（足す）を出さない。行の「載せる」「外す」を出さない。並べ替えと、行を選ぶは、できる。
  - 詳細: 読む所だけ。名前・長さのフォーム、ケーブルを替える、挿し直す、外す、消す、「線の位置を戻す」、定義を開くリンクを出さない。
  - 上の帯・下の帯: 図と部屋の切り替え、種類で絞るは出す。「結線図を管理…」「部屋を管理…」と、場所を選ぶボタンは、出すかどうかを props で受ける（`TopBar` に `manage?: boolean`、`places?: boolean`。既定は true。読み取り専用でも、通信がないときは場所を選べるため。Task 5・7 が渡す）。
  - 図が 1 枚も無い場所: 「結線図を作る」を出さず、「結線図は、まだありません」だけ。

- [ ] **Step 1: 落ちるテストを書く** — `Editor.readOnly.test.tsx`（いまの `Editor` の部品のテストの土台で、`ReadOnlyContext.Provider value={true}` で包む）:
  - 一覧に、足すための入力が無い。行に「載せる」「外す」のボタンが無い。
  - 箱を選ぶと、詳細に名前と型番と端子が出る。フォーム・「消す」・「ケーブルを替える」・定義へのリンクが無い。
  - 線を選ぶと、両端が出る。「外す」「挿し直す」「線の位置を戻す」が無い。`role="slider"`（線の位置）が無い。
  - Delete キーを押しても、何も起きない。
  - テストの終わりに、`fetch` の呼び出しに GET 以外が 1 つも無い（描く、選ぶ、全体を収める、の後）。
  - `ReadOnlyContext` が false のときは、いまのテストが変わらず通る（いまのテストを直さない）。
  - `placePaths.test.tsx`: context が `(id) => '/s/abc'` のとき、`diagram(1, 5)` は `/s/abc/diagrams/5`、`plan(1)` は `/s/abc/plan`、`plan(1, 3)` は `/s/abc/plan/3`、`?only=` が付く。
- [ ] **Step 2:** 走らせて、落ちることを確かめる。
- [ ] **Step 3:** 実装する。React Flow の、箱を動かす・つなぐ・線の端を替える、の 3 つの設定を、読み取り専用で切る（名前は、入っている版の型定義で確かめる）。操作の部品は、CSS で隠すのではなく、描かない。
- [ ] **Step 4:** `pnpm --dir web test`、ビルドと `check-bundle.sh`。
- [ ] **Step 5:** コミット `feat(web): 結線図の読み取り専用の形`

### Task 4: 読み取り専用の形 — 配置図

**Files:**
- Modify: `web/src/places/plan/`（`PlanEditor.tsx`、`Plan.tsx`、`PlanPanel.tsx`、`PlanListTab.tsx`、`PlanSelectionTab.tsx`、`FurnitureList.tsx`、`PlanItemNode.tsx`、`FurnitureNode.tsx`、`RoomNode.tsx`）
- Test: `web/src/places/plan/PlanEditor.readOnly.test.tsx`

**Interfaces:**
- Consumes: `useReadOnly()`、`usePlacePaths()`（Task 3）。
- 読み取り専用のとき:
  - 図: 実物・家具を動かせない、回せない、大きさを変えられない。一覧から図へ引いて置けない。選ぶ・動かす・拡大するは、できる。
  - 一覧: 入力（足す）、「置く」「外す」、「家具を足す」の折りたたみを出さない。実物の表と家具の表、並べ替え、選ぶは、そのまま。
  - 詳細: 場所の文（位置、「○○にあります」、「置いていません」）、ケーブルの両端・直線距離・長さの目安は出す。位置・向き・高さ・大きさのフォーム、「外す」「消す」、家具を直すフォームを出さない。
  - 部屋が 1 つも無い場所: 「部屋を作る」を出さず、「部屋は、まだありません」だけ。

- [ ] **Step 1: 落ちるテストを書く** — `PlanEditor.readOnly.test.tsx`:
  - 一覧に、入力・「置く」「外す」・「家具を足す」が無い。家具の表はある。
  - 実物を選ぶと、見出しの下に場所の文。フォームと「外す」が無い。
  - 家具を選ぶと、名前と大きさ。直すフォームと「消す」が無い。
  - ケーブルを選ぶと、両端と距離と長さの目安が出る（いまの計算と同じ値）。
  - 終わりに、`fetch` の呼び出しに GET 以外が無い。
- [ ] **Step 2〜4:** Task 3 と同じ流れ（落ちる → 実装 → 全体のテスト、ビルド、`check-bundle.sh`）。
- [ ] **Step 5:** コミット `feat(web): 配置図の読み取り専用の形`

### Task 5: 公開の画面と、持ち主の操作

**Files:**
- Create: `web/src/shared/SharedApp.tsx`（道）、`SharedShell.tsx`（枠）、`SharedDiagramPage.tsx`、`SharedPlanPage.tsx`、`sharedApi.ts`、`web/src/places/ShareLink.tsx`
- Modify: `web/src/App.tsx`（入口）、`web/src/app/AppShell.tsx`（`BarSlot` を export。入口）、`web/src/places/PlacesModal.tsx`、`web/src/places/placesApi.ts`、`web/index.html`、`web/public/.htaccess`
- Test: `web/src/shared/SharedApp.test.tsx`、`web/src/places/ShareLink.test.tsx`、`e2e/tests/share.spec.ts`

**Interfaces:**
- Consumes: Task 2 の API、Task 3・4 の `ReadOnlyContext`・`PlaceBaseContext`・`TopBar` の props、`Editor`・`PlanEditor`。
- Produces（入口）: `App.tsx` の `default export` は、道が `/s/` で始まれば、後から読み込む `SharedApp` を描き、そうでなければ、いまの中身（別の部品に分ける）を描く。**公開の道では、`useMe` を呼ばない。**
- Produces: `sharedApi.ts` に `getShared(token: string): Promise<Graph>`（`GET /shared/{token}`。いまの graph と同じ検査）、問い合わせのキーは `['shared', token]`。
- Produces（道）: `/s/:token`（結線図があれば最初の図へ、無ければ配置図へ、どちらも無ければ「まだ何もありません」）、`/s/:token/diagrams/:diagramId`、`/s/:token/plan`、`/s/:token/plan/:roomId`。
- `SharedShell`: 上の帯は、ロゴ（リンクにしない）、ページの道具の置き場（`BarSlot`）、「読み取り専用」の印（文字で）。☰ と、モーダルは無い。`document.title` は、場所の名前。開いている間、`<meta name="robots" content="noindex">` を足す。
- 公開のページは、`ReadOnlyContext` を true、`PlaceBaseContext` を `() => '/s/' + token` にして、`Editor`・`PlanEditor` を載せる。`TopBar` には `manage={false}`、`places={false}`。位置の保存・取り直しの確かめ・最後に開いた図の記録は、つながない。
- 404 のとき: 「このリンクは、無効になったか、まちがっています」（`role="alert"`）。つながらないとき: いまの `GraphLoadFailed` と同じ文と「やり直す」。
- `ShareLink`（場所のモーダルの、場所の行の中）: props は `place: { id: number; share_token: string | null }`。
  - 無いとき: ボタン「公開リンクを作る」。
  - あるとき: 読むだけの入力欄に URL（`location.origin + '/s/' + token`。名前「公開リンク」）、「写す」（`navigator.clipboard.writeText`。写せたら「写しました」を `role="status"` で。写せない環境では、欄を選んだ状態にする）、「作り直す」、「無効にする」。後の 2 つは、押すと、その場に確かめ（「前のリンクは、開けなくなります」＋「作り直す」／「無効にする」＋「やめる」）。
  - 成功したら、場所の一覧の問い合わせを書き替える。失敗は、その場に文（いまの `messageFor`）。
- `web/index.html` に `<meta name="referrer" content="same-origin">`。`web/public/.htaccess` に、`/s/` の道の応答へ `X-Robots-Tag: noindex` を付ける行（`mod_headers` があるときだけ。`<If>` が使えるかは、Task 8 の確認用の環境で確かめる。使えなければ、meta だけにして、記録に書く）。

- [ ] **Step 1: 落ちるテストを書く**
  - `SharedApp.test.tsx`: `/s/{token}` を開くと、`/api/shared/{token}` を 1 回読み、最初の結線図へ移る。`/api/me` を呼ばない。帯に「読み取り専用」、☰ が無い。図の切り替えのリンクが `/s/{token}/…`。404 のときの文。結線図が無く部屋がある場所は、配置図へ。
  - `ShareLink.test.tsx`: 作る → URL が出る。写す → `writeText` に URL。作り直す → 確かめ → `PUT`、URL が変わる。無効にする → 確かめ → `DELETE`、「公開リンクを作る」に戻る。「やめる」で、何も送らない。失敗の文。
  - `e2e/tests/share.spec.ts`（desktop と mobile）: 場所に実物 2 つと結線、部屋と家具を用意 → 場所のモーダルでリンクを作る → **鍵のない新しいブラウザ**（`browser.newContext()`）で URL を開く → 箱と線が見える、一覧に入力が無い、箱を選ぶと詳細が出る、配置図へ切り替えられる、その間に GET 以外の要求が 0（`page.on('request')` で数える）、`/api/me` への要求が 0 → 持ち主が無効にする → 読み込み直すと「このリンクは、無効になったか…」。
- [ ] **Step 2:** 走らせて、落ちることを確かめる。
- [ ] **Step 3:** 実装する。
- [ ] **Step 4:** `pnpm --dir web test`、ビルドと `check-bundle.sh`、e2e の `share.spec.ts`（単独の回し方は `env-notes.md`）。幅 1280 と 390 の、公開の画面と、場所のモーダルの画像を撮って、報告に道を書く。
- [ ] **Step 5:** コミット `feat(web): 公開リンクの画面と、場所のモーダルでの操作`

### Task 6: PWA — ホーム画面と、画面のファイルを端末に残す

**Files:**
- Create: `web/src/sw.ts`、`web/src/pwa/register.ts`、`web/src/pwa/UpdateBand.tsx`、`web/public/manifest.webmanifest`、`web/public/icon-192.png`、`icon-512.png`、`icon-maskable-512.png`
- Modify: `web/package.json`（`vite-plugin-pwa`、`workbox-precaching` を開発用に）、`web/vite.config.ts`、`web/index.html`（manifest のリンク）、`web/src/main.tsx`（入口）、`web/tsconfig.app.json`（Service Worker の型）、`tools/deploy/src/deploy.ts`（送る順）、`scripts/build-dist.sh`（揃っているかの確かめ）、`e2e/playwright.config.ts`
- Test: `web/src/pwa/UpdateBand.test.tsx`、`tools/deploy` の送る順のテスト、`e2e/tests/pwa.spec.ts`

**Interfaces:**
- Produces: ビルドの後、`web/dist/sw.js` と `manifest.webmanifest` がある。`sw.js` は、画面のファイル（HTML、JS、CSS、アイコン、manifest）の一覧を持つ。`.htaccess` は一覧に入れない。
- `sw.ts`: 一覧のファイルを端末に残して返す。ページの移動（navigate）は、`/api/` と `/_private` で始まる道を除いて、`index.html` を返す。**自分からは、待っている新しい版を有効にしない**（ページから「入れ替える」の知らせが来たときだけ）。
- Produces（入口）: `main.tsx` に 1 行だけ — `if (import.meta.env.PROD && 'serviceWorker' in navigator) void import('./pwa/register')`。
- `register.ts`: `virtual:pwa-register` の `registerSW` で登録する。新しい版が待っていると分かったら、`document.body` の最後に置き場を作り、`UpdateBand` を描く。
- `UpdateBand`: props は `onReload: () => void`。画面の下に、「新しい版があります」と、ボタン「読み込み直す」。`role="status"`。図や下の帯を隠さない位置（下の帯があれば、その上）。閉じるボタンは無い。
- `manifest.webmanifest`: `name`・`short_name` は `connections`、`lang` は `ja`、`start_url` と `scope` は `/`、`display` は `standalone`、`theme_color` は `index.html` の `theme-color` と同じ、`background_color` は明るい配色の地の色、アイコン 3 つ（192、512、512 の `maskable`）。
- アイコンは、`work/connections-icon.png` から作る（区切り 9 で `apple-touch-icon.png` を作ったときと同じ道具。`docs/journal/09-…` を見る）。`maskable` は、まわりに余白を足す（絵が、中央の 80% に収まる）。`work/` はコミットしない。
- `tools/deploy` の送る順: `index.html` の後、いちばん最後に `sw.js`（`index.html` → `sw.js` の順。新しい `sw.js` が出る時点で、入口も塊も新しいものが揃っているように）。
- `scripts/build-dist.sh` の「揃っているか」に、`sw.js` と `manifest.webmanifest`。
- `e2e/playwright.config.ts`: 全体の `use` に `serviceWorkers: 'block'`（いまのテストは、Service Worker なしのまま）。`pwa.spec.ts` と Task 7 の `offline.spec.ts` だけ、`test.use({ serviceWorkers: 'allow' })`。

- [ ] **Step 1:** `vite-plugin-pwa` と `workbox-precaching` を入れる（`NODE_OPTIONS=--dns-result-order=ipv4first pnpm --dir web add -D …`）。入った版の文書で、`injectManifest`、`injectRegister`、`registerSW` の書き方を確かめ、確かめた先を報告に書く。
- [ ] **Step 2: 落ちるテストを書く**
  - `UpdateBand.test.tsx`: 文とボタンが出る。押すと `onReload` が 1 回。
  - `tools/deploy`: `sendOrder(['index.html', 'sw.js', 'assets/a.js', '.htaccess'])` の最後の 2 つが `index.html`、`sw.js`。
  - `e2e/tests/pwa.spec.ts`: (a) `link[rel=manifest]` があり、取れて、JSON の `display` が `standalone`、アイコン 3 つが 200。(b) 開いてしばらくすると、`navigator.serviceWorker.ready` が返る。(c) その後、`context.setOffline(true)` で読み込み直しても、白い画面にならず、ロゴが出る（中身は Task 7）。(d) `/api/health` は、通信なしのとき、失敗する（控えから返らない）。
- [ ] **Step 3:** 実装する。
- [ ] **Step 4:** `pnpm --dir web test`、`pnpm --dir tools/deploy test`、ビルドと `check-bundle.sh`、`scripts/build-dist.sh`、e2e の `pwa.spec.ts` と、いまの spec から 2 つ（`diagram.spec.ts`、`login.spec.ts`）が、変わらず通ること。
- [ ] **Step 5:** `docs/setup-lolipop.md` に、「`sw.js` は毎回サーバに確かめさせる（`.htaccess` の `no-cache`）」「新しい版は、開いている画面に帯で知らせる」を 2〜3 行。
- [ ] **Step 6:** コミット `feat(web): PWA（ホーム画面、画面のファイルを端末に残す、新しい版の知らせ）`

### Task 7: 通信がないとき

**Files:**
- Create: `web/src/pwa/apiCache.ts`（Service Worker の中で使う、控えの決まり）、`web/src/api/offline.ts`（入口）、`web/src/pwa/OfflineBand.tsx`
- Modify: `web/src/sw.ts`、`web/src/api/client.ts`（入口）、`web/src/app/queryClient.ts`（入口）、`web/src/app/MainMenu.tsx`（入口）、`web/src/pwa/register.ts`、`web/src/places/DiagramPage.tsx`、`web/src/places/plan/PlanPage.tsx`、`web/src/places/PlacesModal.tsx`、`web/src/auth/Settings.tsx`（案内の 1 文）
- Test: `web/src/pwa/apiCache.test.ts`、`web/src/api/offline.test.ts`、`web/src/api/client.test.ts`（足す）、`web/src/pwa/OfflineBand.test.tsx`、`e2e/tests/offline.spec.ts`

**Interfaces:**
- `apiCache.ts`（DOM にも Service Worker にも寄らない形で書き、Vitest で確かめる）:
  - `isKept(method: string, pathname: string): boolean` — `GET` で、`/api/me`、`/api/places`、`/api/places/{正の整数}/graph` のどれかにちょうど合うときだけ true（問い合わせの文字列が付いていれば false）。
  - `answer(request: Request, deps: { fetch: typeof fetch; cache: Pick<Cache, 'match' | 'put' | 'delete'>; now: () => Date; timeoutMs: number }): Promise<Response>`
    - 先に `deps.fetch`。`timeoutMs`（8000）で打ち切る。
    - 応答が 200: 写しに、取得した時刻のヘッダ `X-Connections-Fetched-At`（ISO 8601）を付けて `cache.put`。画面へは、もとの応答を返す。
    - 応答が 401・404: `cache.delete`。そのまま返す。ほかの状態（5xx など）: 控えに触らず、そのまま返す。
    - 届かない（例外、打ち切り）: 控えがあれば、それに `X-Connections-Cached-At`（控えの `X-Connections-Fetched-At` の値）を付けて返す。無ければ、例外をそのまま投げる。
  - 控えの置き場の名前は `connections-api`（`export const API_CACHE = 'connections-api'`）。
- `sw.ts`: `fetch` の出来事で、`isKept` のものだけ `answer` に渡す。ほかの `/api/` には、何もしない（`respondWith` を呼ばない）。
- `api/offline.ts`（入口）: `noteResponse(cachedAt: string | null): void`、`useCachedAt(): string | null`（`useSyncExternalStore`）、`getCachedAt()`。値が変わったときだけ知らせる。
- `api/client.ts`（入口）: `GET` の応答を受けたら、`noteResponse(res.headers.get('X-Connections-Cached-At'))`。GET 以外では呼ばない。通信の失敗（`NETWORK`）では、値を変えない。
- `app/queryClient.ts`（入口）: 問い合わせの既定に `networkMode: 'offlineFirst'`（ブラウザが「オフライン」と言っていても、1 回は取りに行く）。`forgetUserData` の中で、`globalThis.caches?.delete('connections-api')`（失敗は握りつぶす）。
- `MainMenu`（入口）: `useCachedAt()` が null でないとき、「定義」「設定」「確認」を、いまの「準備中」と同じ押せない形にし、説明は「通信がないため、開けません」。
- `OfflineBand`: `register.ts` が、`UpdateBand` と同じ置き場に描く（入口に入れない）。`useCachedAt()` が null でないとき、「通信がありません。{M}月{D}日 {H}時{mm}分に取得した内容です」（端末の時刻で）。`role="status"`。null になったら消える。
- `DiagramPage`・`PlanPage`: `ReadOnlyContext` に `useCachedAt() !== null` を渡す。読み取り専用の間は、位置の保存・取り直しの確かめ（`useRecheck`）を動かさない。`TopBar` に `manage={false}`（場所を選ぶボタンは出す）。場所の中身が、控えにも無いとき（`NETWORK` で、データが無い）は、「通信がないため、表示できません」と「やり直す」。
- `PlacesModal`: `useCachedAt()` が null でないとき、場所の名前を押して移るだけ。足す、名前を直す、消す、`ShareLink` を出さない。
- 設定の画面の、鍵についての案内: いつも「この端末には、通信がないときのために、最後に見た内容が残ります。共有の機械では、使い終わったら、ブラウザの設定で、このサイトのデータを消してください（鍵と、残した内容が消えます。サーバのデータは残ります）」。復元用のキーを作ってある人には「消した後は、復元用のキーで戻せます」、作っていない人には、目立つ形（色だけに頼らない）で「消す前に、復元用のキーを作ってください。キーが無いと、サーバのデータへ戻れません」（キーを作っていない人が従うと、サーバのデータへ戻れなくなる。アプリの中に、端末から鍵だけを外す操作は無い。「鍵を消してください」とすると、退会と取り違える）。

- [ ] **Step 1: 落ちるテストを書く**
  - `apiCache.test.ts`: `isKept` の表（`/api/me` ○、`/api/places` ○、`/api/places/3/graph` ○、`/api/places/3/graph?x=1` ×、`/api/places/0/graph` ×、`/api/account/key` ×、`/api/shared/…` ×、`/api/health` ×、`POST /api/places` ×）。`answer`: 200 で控えが替わり、時刻が付く／届かないとき、控えが `X-Connections-Cached-At` 付きで返る／控えが無ければ投げる／8 秒で打ち切って控え／401 と 404 で控えが消え、応答はそのまま／500 で控えは残り、応答は 500 のまま（控えを返さない）。
  - `offline.test.ts`、`client.test.ts`: ヘッダがあれば値が入る。無い GET で null に戻る。POST では変わらない。`NETWORK` では変わらない。
  - `OfflineBand.test.tsx`: 文と時刻。null で消える。
  - いまの部品のテストに足す: `MainMenu`（3 つが押せない。説明の文）、`PlacesModal`（選ぶだけ）。
  - `e2e/tests/offline.spec.ts`（`serviceWorkers: 'allow'`。desktop と mobile）:
    1. 場所を開き、`navigator.serviceWorker.ready` を待って、もう一度読み込む（控えができる）→ `context.setOffline(true)` → 読み込み直す → 図が出る、帯に「通信がありません」と時刻、一覧に入力が無い、箱を選ぶと詳細が出る、☰ の「設定」が押せない。
    2. 開いたことのない場所の URL → 「通信がないため、表示できません」。
    3. `context.setOffline(false)` → 「やり直す」か、しばらく待つと、帯が消え、一覧の入力が戻る。
    4. 通信がある状態で、設定から退会する（アプリの中で鍵が無くなる操作は、退会だけ） → 通信なしにして `/` を開く → 前の人の場所の名前が、どこにも出ない（案内の画面か、つながらない旨）。
- [ ] **Step 2:** 走らせて、落ちることを確かめる。
- [ ] **Step 3:** 実装する。
- [ ] **Step 4:** `pnpm --dir web test`、ビルドと `check-bundle.sh`、e2e の `offline.spec.ts`・`pwa.spec.ts`・`share.spec.ts`。幅 1280 と 390 の、通信がないときの画像を撮って、報告に道を書く。
- [ ] **Step 5:** コミット `feat(web): 通信がないときは、最後に取得した内容を読み取り専用で出す`

### Task 8: 全体の確かめと、文書

**Files:**
- Modify: `docs/setup-lolipop.md`、`CLAUDE.md`（計画の行）、設計書（実装で決まった細部を 5.19 に書き足す）

- [ ] **Step 1:** `scripts/test.sh` を通す（1 回だけ。終わりの `EXIT=` を見る）。
- [ ] **Step 2:** `scripts/rehearse-deploy.sh` を通す（`0032` が 1 回目に適用され、2 回目は空。`sw.js` が最後の組で送られる）。
- [ ] **Step 3:** 手引きに、確認用の環境で確かめること（進行役が、デプロイの後に行う）を書く: `sw.js` と `manifest.webmanifest` の応答のヘッダ（`Cache-Control: no-cache`、種類）、`/s/…` の `X-Robots-Tag`、スマホでホーム画面に置く、機内モードで開く、新しい版の帯（2 回デプロイして確かめる）。
- [ ] **Step 4:** コミット `docs: 区切り 13 の手引きと、設計書の書き足し`
