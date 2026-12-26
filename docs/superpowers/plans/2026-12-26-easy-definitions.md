# 定義を楽にする（区切り 8）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 定義を登録する手間を減らす。アプリが汎用の定義（ありふれたケーブル、アダプタ、機器）を用意し、線を引くと合う汎用のケーブルが自動ではさまる。製品名とポートの名前は入れなくてもよくなり、ポートの向きは形に合った言葉（ホスト・デバイス、給電・受電）で出る。

**Architecture:** 汎用の定義は、ログインできない利用者（「アプリ」）の定義として `definitions` に入れ、リポジトリの 1 つのファイルから、デプロイの中のテーブルの変更の処理で合わせる。こうして、いまの「探す」「取り込む」「更新があります」を、そのまま使う。ケーブルの自動の選択は、サーバの 1 か所（純粋な関数 `CableChoice`）が決め、いまの「定義からケーブルを作ってはさむ」処理へ渡す。名前の無いポートと、向きの言葉は、保存する値を変えず、画面の 1 か所で作る。最初の Task で、最初に読み込む JavaScript を減らし、大きさの上限をテストで見張る。

**Tech Stack:** 区切り 7 と同じ（PHP 8.3〜8.5、MySQL 8.4、React 19 + TypeScript + Vite、React Router、TanStack Query、`zod/mini`、`@xyflow/react` 13、Vitest、PHPUnit 12、Playwright）。ライブラリは増やさない。

**Spec:** `docs/superpowers/specs/2026-12-23-connections-design.md`（5.2 定義と取り込み、5.3 ポート、5.4 ケーブルとアダプタ、5.5 結線の規則、5.13 汎用の定義と、ケーブルの自動の選択、6.6 データ（ロックの順を含む）、6.7 テーブルの変更、7 章）

**ブランチ:** `feat/easy-definitions`

## 設計書に無い細部と、私の判断

設計書の 5.2、5.3、5.13 節は、利用者が承認した（2026-12-25）。次の 2 つは、利用者が決めた（2026-12-26）。

- **実物がある定義の種類の変更**：ケーブルへ、またはケーブルからの変更だけを断る（409 `KIND_IN_USE`）。機器とアダプタの間は、変えられる。取り込みで種類が変わるときも、同じ。
- **「直接つなぐに変える」のときのケーブル**：汎用の定義の写しから作った実物で、名前も長さの上書きも入っていないものだけを、一緒に消す。それ以外のケーブルは、つながっていない実物として残す。

次は、計画で決めた細部。Task 2 の最初の手順で、設計書の該当の節に「私の判断。2026-12-26」として書き足す。

- **名前の決まり（サーバ）**：製品名（`name`）は 0〜200 文字。型番（`model`）と製品名の両方が空なら、422（欄は `name`、文は「型番か製品名の、どちらかを入れてください」）。ポートの表示名（`label`）は 0〜60 文字。
- **定義の題名（画面）**：これまでどおり、メーカー、型番、製品名のうち、空でないものを空白でつなぐ（`titleOf`）。製品名が空なら「メーカー 型番」になる。製品名だけを単独で出している所は、空なら型番を出す（`definitionName`）。
- **名前の無いポートの名前（画面の 1 か所。`web/src/definitions/portNames.ts`）**：`形の表示名` + （向きが指定なしでなければ）空白 + `向きの言葉`。同じ定義の中に、名前が無く、形と向きが同じポートが 2 つ以上あれば、並びの順に、空白 + 番号（1 から）を付ける。例：「HDMI 入力」「HDMI 入力 1」「HDMI 入力 2」「USB-C」。利用者が付けた名前と重なっても、何もしない。
- **向きの言葉（画面の 1 か所。`web/src/definitions/directionWords.ts`）**：設計書 5.3 の表のとおり。USB の仲間は `usb-a`、`usb-b`、`usb-c`、`usb-micro-b`、`usb-mini-b`、`lightning`。電源の仲間は `ac`、`iec-c13-c14`、`iec-c5-c6`、`iec-c7-c8`、`dc-barrel`。`places/families.ts` の `usb`、`power` と同じ集合であることを、テストで見張る（`families.ts` は図と一緒に後から読み込むので、import しない）。「指定なし」は、どの形でも「指定なし」。
- **向きの警告の文**：両端の向きの言葉が同じなら「（言葉）どうしをつないでいます」（「ホストどうしをつないでいます」）。両端の言葉が違うとき（USB の出力と HDMI の出力など）は、「出力」「入力」を使う。つないだ直後の知らせは「（言葉）どうしがつながっています。つないだままにできます」。
- **使っているポートを消そうとしたときの文（409 `PORT_IN_USE`）**：名前のあるポートは名前を並べ、名前の無いポートは「名前のないポート N 個」とまとめる（名前を作る処理を、サーバに持たないため）。
- **汎用の定義の持ち主**：`users` に 1 行。`google_sub` は `app:generic`（Google の識別子は数字だけなので、ログインでは作られない）、`email` は空、`name` は「アプリ」。
- **汎用の定義の印**：`definitions.generic_key`（`VARCHAR(40)`、`NULL` 可、UNIQUE）。汎用の定義だけが値を持つ。写しには写さない。
- **一覧のファイル**：`api/src/Definitions/generic_definitions.php`（配列を返す）。1 件は `key`（`^[a-z0-9-]{1,40}$`）と、定義の入力と同じ形（`kind`、`maker`、`model`、`name`、`memo`、大きさ、`ports`）。ポートの `port_key` は、16 桁の 16 進の固定の値。
- **合わせる処理**（`GenericCatalog::sync`）：`POST /api/_ops/migrate` の中で、SQL の適用の後に、毎回行う。ファイルにあって DB に無いものは作る。内容が違えば直す（版番号が 1 増える。同じなら増えない）。ファイルから消えたものは、消さずに隠す（`hidden_at`。写しと、その実物を壊さない）。ファイルに戻れば、隠すのをやめる。応答に `"generic":{"created":n,"updated":n,"hidden":n}` を足す。失敗は 500 `GENERIC_SYNC_FAILED`（何度流しても同じ結果になる）。
- **探す画面**：汎用の定義を、先頭に出す（並びの最初の条件）。応答の `Summary` と `Detail` に `generic`（真偽）を足す。印の文は「汎用」。汎用の定義の「取り込まれた回数」は、これまでどおり数える。
- **自動の選択の入口**：`POST /places/{id}/connections` の `via` に `{"auto":true,"x":0,"y":0}`。`diagram_id` は必須。応答は、これまでと同じ形（`connections`、作ったケーブルの `item` と `definition`）。
- **選び方（`CableChoice::pick`）**
  1. 両端が別の実物で、形が同じ、オスとメスの組なら、直接。
  2. そうでなければ、汎用のケーブル（隠されていない、種類がケーブル、ポートが 2 個）を `generic_key` の順に見て、片方の端子が A に合い、もう片方が B に合う最初のもの。
  3. 無ければ、直接（警告つき）。両端が同じ実物のときは、直接つなげないので 422（欄は `b`、文は「合う汎用のケーブルがありません。線を引かずに、自分のケーブルを置いてからつないでください」）。
- **写しの用意**：選んだ汎用のケーブルについて、自分の定義のうち、取り込み元がその定義で、種類がケーブル、ポートが 2 個のものがあれば、いちばん古いものを使う。無ければ、取り込む（写しを作る）。定義の数が上限なら 409 `TOO_MANY`（文は「定義の数が上限（500 個）です。使わない定義を消してください」）。
- **写しの用意は、場所のトランザクションの外で、先に行う。** 場所の行 → 利用者の行、の順のロックを作らないため。後の結線が失敗すると、写しだけが残るが、害は無い（自分の定義の一覧に、汎用のケーブルが 1 つ増えるだけ）。選ぶための端子の読み（形とオス・メス）も、ロックの外。その後で端子が変わっていても、結線に警告が付くだけ。
- **直接つなぐに変える**：`POST /items/{id}/bypass`（本文なし）。両端がつながった 2 ポートのケーブルの、2 つの結線を消し、両隣を直接つなぐ。両隣が同じ実物なら 422。応答は `{"connections":[…1 件],"removed_item_id":id か null}`。
- **直接の線に、ケーブルをはさむ**：`POST /connections/{id}/via`。本文は `{"item_id"}` か `{"definition_id","x","y"}` と、`diagram_id`（`definition_id` のとき必須）。その結線を消し、ケーブルをはさんだ 2 つを作る。検査と応答は、つなぐ API のケーブルの場合と同じ。
- **線を引いた後の画面**：選ぶ画面は出さない。つないだ線を選んだ状態にし、「選択」のタブを開く。ケーブルが入ったときは「（ケーブルの題名）をはさんでつなぎました」と知らせる。
- **最初に読み込む JavaScript の上限**：Task 1 で減らした後の実測に 2.0 kB を足し、0.5 kB 単位に切り上げた値を、新しい上限にする（`web/bundle-budget.json`）。`scripts/test.sh` が、ビルドの後に比べる。
- **この区切りでは入れないもの**
  - 汎用の定義の報告と、管理者が隠す操作（区切り 10）。
  - 系統の外の定義を、画面から取り込みの相手に選ぶ入口。
  - 自分で登録したケーブルの実物を、自動ではさむこと（設計書 5.13 で、しないと決めた）。
  - 公開リンク、通信がないときの表示（区切り 9）。

## Global Constraints

- SSH、SFTP、サーバ上でのコマンド実行を使わない。サーバに届く手段は、FTPS と HTTPS だけ。
- cron を使わない（この計画では 0 個）。
- PHP のコードは 8.3、8.4、8.5 のどれでも、CGI 版でもモジュール版でも動く。PHP の設定を `.htaccess` や php.ini に書かない。JSON は `Response` が作る（`json_encode` を直接、応答に使わない）。
- 時間のかかる処理は、30 秒と 128M に収まるように作る（設計書 9.3）。汎用の定義を合わせる処理も、この中に収める。
- Composer で入れる実行時のライブラリは `firebase/php-jwt` の 1 個だけ。画面のライブラリも増やさない。
- API の認証に `Authorization` ヘッダを使わない。ログインは Cookie（`AuthController::requireUser`）。
- テーブルの変更は、`api/migrations/` の番号付きの SQL。1 ファイルに 1 文。名前は `^\d{4}_[a-z0-9_]+\.sql$`。この計画の番号は `0018`、`0019`。データを入れる SQL は、2 度流れても増えない形（`WHERE NOT EXISTS`）にし、`NOW()` を書かない。
- SQL は、すべてプレースホルダ。時刻は、注入した時計（UTC）から渡す。アプリのコードで `NOW()` を使わない。
- 応答の誤りの形は `{"error":{"code":"…","message":"…"}}`。入力の誤りは 422 `VALIDATION` で、`error.fields`（欄の名前 → 日本語の文）を足す。一番上の段の余計なキーは 422。
- **ほかの人の場所、結線図、実物、結線は、読むことも書くこともできない。あることも教えない（404 `NOT_FOUND`）。** 本文の中の id が、ほかの人のものや別の場所のもののときは、無い id と同じ 422。
- **ほかの人の定義の応答に、持ち主を示すものを入れない。** 汎用の定義は `generic` の印だけを出す（持ち主の id、名前は出さない）。
- **ロックの順は、設計書 6.6 のとおり。** 場所の中の書き込みは、トランザクションの最初の文で、場所の行を `FOR UPDATE`。その後に、定義の行（`FOR SHARE`）、ポートの行（`FOR SHARE`）。定義の保存と削除は、定義の行の `FOR UPDATE` から始め、場所の行をロックしない。場所の id が要求に無いとき（`/items/{id}`、`/connections/{id}`）は、トランザクションの前に読んでおき、ロックの後で確かめ直す。判断に使う読みは、ロックの後に置く。**場所の行を押さえたまま、利用者の行をロックしない。**
- 定義の内容、実物・図の名前、位置、メールアドレスを、ログに書かない。
- WAF を無効にしない。除外の規則を足さない。
- 秘密の値、実際のドメイン名、ホスト名、アカウント名、メールアドレス、Google のクライアント ID を、リポジトリのファイルに書かない。例には `connections.example.com` と `user@example.com` を使う。
- 最初に読み込む JavaScript は、Task 1 で決めた上限以下。図の画面の部品は、図と一緒に、開いたときにだけ読み込む。
- 画面の文は日本語。操作は、キーボードでもできる。送信中のボタンは `aria-disabled`、二重の送信は `useBusy`。保存（mutation）は、自動で送り直さない。
- 判定を 2 か所に持たない。形とオス・メスの判定は `PortMatch`、ケーブルの選び方は `CableChoice`、名前の無いポートの名前は `portNames.ts`、向きの言葉は `directionWords.ts`。
- **どの Task も、`scripts/test.sh` が通って終わる。** 画面の流れを変える Task は、既存のブラウザでの通しの確認（`e2e/tests/*.spec.ts`）を、新しい流れに合わせて直す。確かめる内容は、減らさない。直した点を、報告に書く。
- e2e は、固定の待ち時間を使わない（`e2e/tests/flow.ts` の補助を使う）。
- 見た目を変えた Task は、幅 1280 と 390 の画像（明るい配色と暗い配色）を撮り、報告に場所を書く。報告に見た目を書くときは、画像を開いて確かめてから書く。
- コミットは `feat/easy-definitions` に行う。main へのマージと push、確認用の環境へのデプロイは、利用者の指示を受けてから。

## Review Focus

1. **名前が空の定義とポートが、どこかで空のまま出る・落ちる**：製品名が空の定義の題名（一覧、探す、定義の画面、差分、図の箱、ケーブルの線のラベル、ケーブルを選ぶ一覧）。名前の無いポートの名前（定義の画面、差分、図の端子、線を文で表す一覧、使っているポートの誤りの文）。区切り 7 までに作った定義（名前あり）の見え方は、変わらない。→ Task 2、3
2. **汎用の定義を合わせる処理が、2 度流れる・途中で止まる**：2 度流しても、定義もポートも増えず、版番号も増えない。内容を変えたときだけ、版番号が 1 増え、写しに「更新があります」が出る。ポートを消す変更は、写しの実物の結線を壊さない（写しは別の行）。ファイルから消した定義は隠れ、写しは残る。ファイルの誤り（形の打ち間違い、ポートキーの重なり）は、デプロイの前に、テストで落ちる。→ Task 4
3. **汎用の定義の持ち主が、利用者として現れる**：ログインできない。退会、定義の一覧、取り込まれた写しの一覧（`copies`）に、持ち主としての情報が出ない。ほかの利用者が、汎用の定義を直す・消す・自分の定義として使う（実物を作る）ことはできない（404 か 422）。→ Task 4
4. **自動の選択が、選び間違う・二重に作る**：オスどうし（機器の HDMI メスとモニターの HDMI メス、など実際の組）で、合うケーブルが入る。形が同じでオスとメスなら、直接。合うものが無ければ、直接で警告。同じ実物の 2 つの端子。写しが既にあるときは、増やさない。写しを直して 3 ポートにしていたら、新しい写しを作る。定義が上限のとき。結線が失敗したとき（ポートが埋まっていた）に、実物が残らない。ほかの人の場所の実物の id を渡しても、写しができない。→ Task 5
5. **「直接つなぐに変える」「ケーブルをはさむ」で、消してはいけないものが消える**：自分で登録したケーブル、名前や長さを入れた汎用のケーブルは、残る（つながっていない実物として。載っていた図に残る）。汎用で手を入れていないものだけ、すべての図から消える。途中で失敗したら、元の結線のまま。ほかの人の実物・結線には 404。→ Task 6、7

---

### Task 1: 最初に読み込む JavaScript を減らし、上限を見張る

**Files:**
- Modify: `web/src/app/routes.tsx`、`web/src/places/api.ts`、`web/src/places/types.ts`、`web/src/places/PlacesPage.tsx`
- Create: `web/src/places/placesApi.ts`、`web/src/places/placeTypes.ts`、`web/bundle-budget.json`、`scripts/check-bundle.sh`
- Modify: `scripts/test.sh`
- Test: `web/src/app/routes.test.tsx`（あれば。無ければ作る）、`tools/deploy` には触れない

**Interfaces:**
- Produces: `web/bundle-budget.json` は `{"entryGzipBytes": <整数>}`。`scripts/check-bundle.sh` は、`web/dist/index.html` が読み込む入口の `assets/index-*.js` を gzip（`gzip -9 -c | wc -c`）で測り、上限を超えたら、測った値と上限を出して終了コード 1。超えなければ、測った値を 1 行で出す。
- Produces: `places/placesApi.ts`（`listPlaces`、`createPlace`、`renamePlace`、`deletePlace`、`afterPlaceSaved`、`afterPlaceDeleted`）、`places/placeTypes.ts`（`Place`）。`places/api.ts` と `places/types.ts` は、これまでの名前を、そのまま書き出し続ける（図の側の import を変えなくてよいように）。

- [ ] **Step 1: いまの大きさを測って、報告に書く。** `pnpm --dir web build` の `index-*.js` の gzip の値（いまは 116.38 kB）。
- [ ] **Step 2: 失敗するテストを書く。** 経路のテスト：`/definitions/new`、`/definitions/1/edit`、`/definitions/1/merge` を開くと、読み込み中の表示の後に、それぞれのページが出る（`findBy…`）。読み込みに失敗したときは、`LoadBoundary` の文（「ページを表示できませんでした」）が出る。
- [ ] **Step 3: 定義の登録・変更のページと、取り込みのページを `React.lazy` にする。** `routes.tsx` の `LazyPlacePage` と同じ形（`LoadBoundary` と `Suspense`）。受け止めの `key` は、経路ごと。
- [ ] **Step 4: 場所の一覧が使う API と型を、分ける。** `PlacesPage.tsx` が、`Graph` のスキーマを含むファイルを import しないようにする。循環の import を作らない。
- [ ] **Step 5: 測り直す。** 入口の `index-*.js` に、`MergePage`、`DefinitionForm`、`PortsEditor`、`Graph` のスキーマが入っていないことを、ビルドの出力（チャンクの一覧）で確かめ、報告に貼る。**112.0 kB 以下になることを見込む。超えたら、何が残っているかを調べて、報告の懸念に書く**（むりに削らない）。
- [ ] **Step 6: `web/bundle-budget.json` と `scripts/check-bundle.sh` を作り、`scripts/test.sh` の dist のビルドの後に呼ぶ。** 上限は、実測（バイト）に 2000 を足し、500 単位に切り上げた値。上限を 1 に書き換えると `scripts/check-bundle.sh` が終了コード 1 になることを確かめ、出力を報告に貼って、戻す。
- [ ] **Step 7: `scripts/test.sh` が通ることを確かめて、コミット。** `perf(web): 定義の入力と取り込みのページを後から読み込み、入口の大きさをテストで見張る`

### Task 2: 名前を任意に、種類の変更を断る（サーバ）

**Files:**
- Modify: `docs/superpowers/specs/2026-12-23-connections-design.md`（上の「私の判断」を、5.2、5.3、5.4、5.13、6.6 に書き足す。6.6 の「残っていること：実物がある定義の種類を変えられる」を、決めた内容に書き換える）
- Modify: `api/src/Definitions/DefinitionInput.php`、`Definitions.php`、`DefinitionController.php`、`ImportController.php`
- Create: `api/src/Definitions/KindInUse.php`
- Test: `api/tests/Definitions/DefinitionInputTest.php`、`DefinitionEndpointTest.php`、`ImportEndpointTest.php`、`api/tests/Places/InUseTest.php`

**Interfaces:**
- Produces: `final class KindInUse extends \RuntimeException`。`Definitions::replace` が投げる。`DefinitionController::kindInUse(): HttpError`（409 `KIND_IN_USE`、文「この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません」）。`update` と `ImportController::merge` が、これに直す。
- Produces: `DefinitionController::portInUse` の文。名前のあるポートだけなら、これまでと同じ。名前の無いものがあれば「…（HDMI 1、名前のないポート 2 個）」、名前の無いものだけなら「…（名前のないポート 2 個）」。

- [ ] **Step 1: 設計書を直す。** コミットは `docs: 区切り 8 の細部を設計書に書く`。
- [ ] **Step 2: 失敗するテストを書く。**
  - `DefinitionInputTest`：`name` が空で `model` が `ABC-1` → 通り、`name` は `''`。両方が空（空白だけも）→ 422 `fields.name` が「型番か製品名の、どちらかを入れてください」。`name` が 201 文字 → これまでの誤り。ポートの `label` が空 → 通る。`label` が 61 文字 → これまでの誤り。
  - `DefinitionEndpointTest`：`name` が空の定義を作り、`GET` で `name` が `''`、探す（`GET /catalog?q=ABC-1`）で見つかる。
  - 種類（`InUseTest`）：実物がある機器の定義を、アダプタに変える → 200。ケーブルに変える → 409 `KIND_IN_USE`、定義の行もポートも変わらない（版番号も）。実物があるケーブルを機器に → 409。実物が無ければ、どれも 200。取り込み（`merge`）で `fields` に `kind` を選び、機器 → ケーブルになるとき → 409。
  - ロックの順（`RecordingPdo`）：`replace` の文の順が、定義の行の `FOR UPDATE` → ポートの行の `FOR UPDATE` → 実物の数の読み、で、場所の行に触れない。
  - `PORT_IN_USE` の文：名前の無いポートを使っているとき、上の形になる。
- [ ] **Step 3: 実装する。** 種類の検査は `Definitions::replace` の中、`load($id, true)` と版番号の確かめの後。`$current['kind'] !== $input['kind']` で、どちらかが `cable`、かつ `Items::countOfDefinition($id) > 0` のときに投げる。
- [ ] **Step 4: `scripts/test.sh` が通ることを確かめて、コミット。** `feat(api): 製品名とポートの名前を任意にし、実物がある定義の、ケーブルとの間の種類の変更を断る`

### Task 3: 名前を任意に、向きの言葉（画面）

**Files:**
- Create: `web/src/definitions/portNames.ts`、`web/src/definitions/directionWords.ts`（と、それぞれの `.test.ts`）
- Modify: `web/src/definitions/format.ts`、`form.ts`、`DefinitionForm.tsx`、`PortsEditor.tsx`、`DefinitionPage.tsx`、`MergeSections.tsx`、`merge.ts`、`web/src/api/session.ts`（`KIND_IN_USE` の文）
- Modify: `web/src/places/diagram/model.ts`、`labels.ts`、`notices.ts`、`ConnectionList.tsx`、`web/src/places/plan/`（線の警告の文を出す所）
- Test: 上のそれぞれの `.test.ts(x)`、`e2e/tests/definitions.spec.ts`

**Interfaces:**
- Produces: `directionWord(shape: string, direction: Direction): string`（`none` は「指定なし」）。`clashWord(shapeA: string, shapeB: string, direction: 'in' | 'out'): string`（両端の言葉が同じならその言葉、違えば「出力」か「入力」）。
- Produces: `portNames(ports: readonly { label: string; shape: string; direction: Direction }[]): string[]`（引数と同じ長さ、同じ順）。
- Produces: `definitionName(d: { model: string; name: string }): string`（`name` が空なら `model`）。`titleOf` は変えない。
- Produces: `Line.directionWarning` を `boolean` から `string | null`（ぶつかっている向きの言葉。`clashWord` の値）に変える。`warningTexts` と `connectNotices` は、これから文を作る。`DIRECTION_WARNING_TEXT`、`DIRECTION_NOTICE` の定数は消す。
- Consumes: Task 2 の検査の文と、`KIND_IN_USE`。

- [ ] **Step 1: 失敗するテストを書く。**
  - `directionWords.test.ts`：`directionWord('usb-c','out')` は「ホスト」、`('usb-a','in')` は「デバイス」、`('ac','out')` は「給電」、`('dc-barrel','in')` は「受電」、`('hdmi','out')` は「出力」、`('hdmi','in')` は「入力」、知らない形は「出力」「入力」、`none` はどれも「指定なし」。`clashWord('usb-a','usb-c','out')` は「ホスト」、`('usb-c','hdmi','out')` は「出力」、`('ac','iec-c13-c14','in')` は「受電」。USB と電源の集合が、`places/families.ts` の `SHAPE_FAMILY` の `usb`、`power` と一致する（テストの中でだけ import する）。
  - `portNames.test.ts`：名前があれば、その名前（前後の空白を除く）。`[{label:'',shape:'hdmi',direction:'in'}]` → `['HDMI 入力']`。同じ形と向きの名前なしが 2 つ → `['HDMI 入力 1','HDMI 入力 2']`。間に名前ありが混ざっても、番号は名前なしだけで数える。向きなし → `['USB-C']`、2 つなら `['USB-C 1','USB-C 2']`。USB の出力 → `['USB-A ホスト']`。知らない形は、コードのまま。空の配列 → `[]`。
  - `form.test.ts`：製品名が空で型番あり → 誤りなし。両方が空 → `name` に「型番か製品名の、どちらかを入れてください」。ポートの名前が空 → 誤りなし。
  - `PortsEditor.test.tsx`：名前の欄が空の行に、作られる名前が、入力の手がかり（`placeholder`）として出る。形を USB-A に変えると、向きの選びの項目が「指定なし」「デバイス」「ホスト」になる（値は `none`、`in`、`out` のまま）。AC なら「受電」「給電」。
  - `DefinitionPage.test.tsx`、`MergeSections.test.tsx`：名前の無いポートが、作った名前で出る。向きが、形に合った言葉で出る。製品名が空の定義の見出しが「メーカー 型番」。
  - `model.test.ts`、`labels.test.ts`、`notices.test.ts`：箱の端子の `label` が、作った名前。USB の `out` どうしの線は、警告の文が「ホストどうしをつないでいます」、知らせが「ホストどうしがつながっています。つないだままにできます」。HDMI の `in` どうしは「入力どうし…」。
- [ ] **Step 2: 実装する。** 名前を作る所は `portNames`、向きの言葉は `directionWord` だけ。`format.ts` の `directionLabel` は消し、使っている所を `directionWord` に替える。製品名だけを単独で出している所を `grep` で洗い出し、`definitionName` か `titleOf` にそろえ、見つけた所を報告に書く。定義の入力の画面の製品名の欄から「必須」の印を外し、手がかりの文「空なら、型番を名前として使います」を足す。ポートの名前の欄の手がかりは「空なら、形と向きから名前を作ります」。
- [ ] **Step 3: `e2e/tests/definitions.spec.ts` に足す。** 型番だけ、ポートの名前なしで定義を登録し、定義の画面に、型番の見出しと、作られたポートの名前が出る。
- [ ] **Step 4: 画像を撮る**（定義の入力、定義の画面、結線図の箱と線の警告。幅 1280 と 390、明るい・暗い）。
- [ ] **Step 5: `scripts/test.sh` が通ることを確かめて、コミット。** `feat(web): 製品名とポートの名前を任意にし、向きを形に合った言葉で出す`

### Task 4: 汎用の定義

**Files:**
- Create: `api/migrations/0018_add_generic_key_to_definitions.sql`、`api/migrations/0019_seed_app_user.sql`
- Create: `api/src/Definitions/generic_definitions.php`、`api/src/Definitions/GenericCatalog.php`
- Modify: `api/src/Definitions/Definitions.php`、`DefinitionController.php`、`api/src/Ops/OpsController.php`、`api/src/Kernel.php`
- Modify: `web/src/definitions/types.ts`、`CatalogPage.tsx`、`DefinitionPage.tsx`、`web/src/index.css`
- Modify: `tools/deploy`（migrate の応答の `generic` を、1 行で出す。知らないキーで落ちないことを確かめる）、`scripts/rehearse-deploy.sh`（2 回目に `generic` が 0、0、0 であることを確かめる）
- Test: `api/tests/Definitions/GenericCatalogTest.php`、`GenericFileTest.php`、`CatalogEndpointTest.php`、`api/tests/Ops/MigrateEndpointTest.php`、`api/tests/Definitions/DefinitionTablesTest.php`、`web/src/definitions/CatalogPage.test.tsx`、`e2e/tests/import.spec.ts`

**Interfaces:**
- Produces: `0018` は `ALTER TABLE definitions ADD COLUMN generic_key VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER hidden_at, ADD UNIQUE KEY uq_definitions_generic_key (generic_key)`。`0019` は、`google_sub = 'app:generic'` の行が無いときだけ、`users` に 1 行を入れる（`email` は `''`、`name` は `'アプリ'`、時刻は `'2026-12-26 00:00:00'` の固定の値）。
- Produces: `GenericCatalog::OWNER_SUB = 'app:generic'`。`GenericCatalog::entries(): list<array{key:string, input:Input}>`（ファイルを読み、`DefinitionInput::parse` を通したもの。誤りは `\UnexpectedValueException`）。`GenericCatalog::__construct(\PDO $pdo, Definitions $definitions)`、`sync(): array{created:int, updated:int, hidden:int}`。
- Produces: `Definitions::genericOwnerId(): int`（行が無ければ `\RuntimeException`）。`Definitions::genericCables(): list<array{id:int, generic_key:string, ports:array{0:array{shape:string, gender:string}, 1:array{shape:string, gender:string}}}>`（隠されていない、種類がケーブル、ポートが 2 個。`generic_key` の順）。Task 5 が使う。
- Produces: 応答の `Summary` と `Detail` に `generic: bool`。画面の `Summary`、`Detail` のスキーマにも足す（必須）。`GET /catalog` の並びは、汎用が先、その後は、これまでの順。
- Produces: `POST /api/_ops/migrate` の応答に `generic`。

- [ ] **Step 1: 一覧のファイルを書く。** 次を、最低限、入れる。ポートの向きとオス・メスは、実物のとおりに（機器の側の端子はメス、ケーブルの端はオス、が基本。電源は、壁とタップの口がメスで給電、機器の差し込み口（C14 など）はオスで受電）。大きさは入れない。ケーブルの長さは入れない。メーカーと型番は空、製品名に、下の名前を入れる。
  - ケーブル（どれも 2 ポート、向きは指定なし）：HDMI ケーブル、DisplayPort ケーブル、USB-C ケーブル、USB-A – USB-C ケーブル、USB-A – USB-B ケーブル、USB-A – Micro-B ケーブル、USB-A – Lightning ケーブル、USB-C – Lightning ケーブル、USB-C – HDMI ケーブル、USB-C – DisplayPort ケーブル、LAN ケーブル、電源コード（3 ピン。AC オス – C13 メス）、電源コード（メガネ型）、電源コード（ミッキー型）、延長コード（AC オス – AC メス）、USB-A 延長ケーブル（オス – メス）、3.5mm 音声ケーブル、光デジタルケーブル、アンテナケーブル。
  - アダプタ：USB-C – HDMI 変換、USB-C – DisplayPort 変換、USB-C – USB-A 変換、USB-A – LAN 変換、電源タップ（4 口）、電源タップ（6 口）、USB ハブ（4 ポート）、USB-C ハブ（HDMI、USB-A 2、USB-C 給電）、スイッチングハブ（5 ポート）、スイッチングハブ（8 ポート）、USB 充電器（USB-C 1 口）、AC アダプタ（DC ジャック）。
  - 機器：デスクトップ PC、ノート PC、モニター、テレビ、Wi-Fi ルーター、ゲーム機、NAS、プリンター、レコーダー。
- [ ] **Step 2: 失敗するテストを書く。**
  - `GenericFileTest`（DB なし）：全件が `DefinitionInput::parse` を通る。`key` が形に合い、重ならない。`port_key` が全件にあり、1 つの定義の中で重ならない。ケーブルは、ちょうど 2 ポート。上の名前が、全部ある。**上の一覧のケーブルどうし、同じ端子の組（形とオス・メス）のものが 2 つ無い**（自動の選択が、順番に頼らないように）。
  - `DefinitionTablesTest`：`generic_key` の列と UNIQUE。`0019` の後、`app:generic` の行が 1 つ。`0019` の SQL をもう一度流しても 1 つ。
  - `GenericCatalogTest`：空の DB で `sync()` → `created` が件数、ほかは 0。もう一度 → 0、0、0 で、定義の行数、ポートの行数、どの版番号も `updated_at` も変わらない。1 件の名前を変えた一覧で → `updated` が 1、その定義の版番号だけ 1 増える。ポートを 1 つ足した一覧 → 版番号が 1 増え、既存のポートの行の id は変わらない。1 件を除いた一覧 → `hidden` が 1、その行は残り `hidden_at` が入る。戻すと → `updated` が 1 で `hidden_at` が `NULL`。持ち主の行が無いとき → 例外で、何も書かない。（一覧を差し替えられるよう、`entries` を渡せる形にする。）
  - `CatalogEndpointTest`：`sync()` の後、`GET /catalog` の先頭に汎用が並び、`generic` が真、`mine` が偽。応答のどこにも、持ち主の id、`アプリ`、`app:generic` が出ない。`GET /catalog?kind=cable&q=HDMI` で絞れる。汎用の定義を `POST /definitions/{id}/copy` で取り込め、写しは `generic` が偽、`source` を持つ。一覧を変えて `sync()` すると、写しの `source.has_update` が真になる。汎用の定義への `PUT`、`DELETE` は 404。汎用の定義の id で `POST /places/{id}/items` は 422（自分の定義でない）。汎用の定義の `GET /definitions/{id}` の `copies` は、空（持ち主でないため）。
  - `AuthEndpointTest`：`sub` が `app:generic` の ID トークン（テストの鍵で作る）でログインしようとしても、汎用の持ち主としてログインできない（`sub` は数字だけ、という検査を足す。文は、ほかのトークンの誤りと同じ）。`dev-login` でも作れない（`dev:` で始まるため）。
  - `MigrateEndpointTest`：応答に `generic` があり、2 回目は 0、0、0。一覧の読み込みが失敗するとき 500 `GENERIC_SYNC_FAILED`。
- [ ] **Step 3: 実装する。** `sync` は、1 件ごとに、いまの `Definitions` の作る・入れ替える処理（版番号と `updated_at` の決まり、ポートキーでの突き合わせ）を通す。内容の比べ方を、別に書かない。汎用の持ち主は、定義の上限（500 個）の検査を通るので、一覧は 500 件を超えない（`GenericFileTest` に、200 件以下の検査を足す）。
- [ ] **Step 4: 画面。** 探す画面と定義の画面に「汎用」の印（文字で。色だけに頼らない）。`CatalogPage.test.tsx`：`generic` が真の行に「汎用」が出る。
- [ ] **Step 5: `e2e/tests/import.spec.ts` に足す。** 探す画面で「HDMI ケーブル」を探し、「汎用」の印のある定義を取り込み、自分の定義の一覧に出る。
- [ ] **Step 6: `scripts/rehearse-deploy.sh` を通す。** 1 回目に `0018`、`0019` が適用され `generic.created` が件数、2 回目に何も適用されず `generic` が 0、0、0。出力を報告に貼る。手元の開発用の起動（`scripts/dev.sh`）でも、汎用の定義が入ることを確かめる（入らなければ、入るようにする）。
- [ ] **Step 7: 画像を撮り、`scripts/test.sh` が通ることを確かめて、コミット。** `feat: アプリが用意する汎用の定義を、デプロイの中で合わせる`

### Task 5: ケーブルの自動の選択（サーバ）

**Files:**
- Create: `api/src/Places/CableChoice.php`、`api/src/Places/AutoCable.php`
- Modify: `api/src/Places/ConnectionController.php`、`api/src/Definitions/Definitions.php`、`api/src/Kernel.php`
- Test: `api/tests/Places/CableChoiceTest.php`、`AutoCableEndpointTest.php`、`AutoCableLockOrderTest.php`

**Interfaces:**
- Consumes: `Definitions::genericCables()`、`Definitions::createCopy`（Task 4 まで）。`Connections::connect($placeId, $ownerId, $a, $b, $via, $diagramId)`（いまのまま。変えない）。`PortMatch::warning`。
- Produces: `CableChoice::pick(array $portA, array $portB, bool $sameItem, array $cables): array{0:'direct'}|array{0:'cable', 1:int}|array{0:'none'}`（`$cables` は `genericCables()` の形。DB に触れない）。
- Produces: `Definitions::copyOfGeneric(int $ownerId, int $genericId): int`（上の「写しの用意」のとおり。`TooManyDefinitions`、`SourceUnavailable` を投げる）。
- Produces: `AutoCable::via(int $placeId, int $ownerId, array $a, array $b): ?array{definition_id:int}`（`null` は直接。同じ実物で合うものが無いときは `InvalidConnection(['b' => AutoCable::NO_CABLE_MESSAGE])`）。場所の持ち主の確かめは、呼ぶ側（コントローラの `ownedBy`）が済ませている。端子は、**この場所の実物のものだけ**を読む。読めなければ `null` を返し、後の `connect` に誤りを出させる。
- Produces: 本文の `via` の 4 つ目の形 `{"auto":true,"x":int,"y":int}`。キーは、ちょうどこの 3 つ。`auto` は `true` だけ。`diagram_id` は必須。

- [ ] **Step 1: 失敗するテストを書く。**
  - `CableChoiceTest`（DB なし。`generic_definitions.php` の実際のケーブルを使う）：HDMI メスと HDMI メス → HDMI ケーブル。USB-C メスと USB-A メス → USB-A – USB-C ケーブル（A と B を入れ替えても同じ）。AC メス（タップ）と C14 オス（PC）→ 電源コード（3 ピン）。RJ45 メスどうし → LAN ケーブル。HDMI オス（アダプタから出た線）と HDMI メス → 直接。同じ実物の HDMI メス 2 つ → HDMI ケーブル。合うものが無い組（VGA メスと HDMI メス）→ 別の実物なら `direct`、同じ実物なら `none`。同じ実物でオスとメスが合う → ケーブルを探し、無ければ `none`。ケーブルの一覧が空 → `direct`。
  - `AutoCableEndpointTest`：`via` が `auto` で、HDMI メスどうし → 201。応答に結線 2 件、`item`（定義が、汎用の HDMI ケーブルの写し。名前と長さは `null`）、`definition`。写しが自分の定義に 1 つでき、`source` が汎用の定義。作った実物が、`diagram_id` の図に、`x`、`y` で載る。もう 1 組つなぐ → 写しは増えず、実物が 1 つ増える。合う形 → 結線 1 件、`item` は `null`、写しはできない。合うものが無い → 結線 1 件で `warning` が `shape`。写しを 3 ポートに直してからつなぐ → 新しい写しができる。定義が 500 個 → 409 `TOO_MANY`、実物も結線もできない。`diagram_id` が無い、別の場所の図 → 422 `fields.diagram_id`。`auto` が `false`、余計なキー → 422 `fields.via`。片方の端子に結線がある → 409 `PORT_TAKEN` で、ケーブルの実物は残らない（写しは残ってよい）。ほかの人の場所 → 404 で、写しができない。自分の場所で、`a` にほかの人の実物の id → 422 `fields.a` で、写しができない。汎用の定義が 1 つも無い（`sync` の前）→ 直接。
  - `AutoCableLockOrderTest`（`RecordingPdo`）：文の順が、（トランザクションの外の読み）→ 写しを作るトランザクション（利用者の行の `FOR UPDATE` → 元の定義）→ 終わり → 場所のトランザクション（場所の行の `FOR UPDATE` が最初の文）。場所の行を押さえたまま、`users` の行をロックする文が無い。
- [ ] **Step 2: 実装する。** コントローラの `create` は、`via` が `auto` のとき、検査の後に `AutoCable::via` を呼び、戻りに `x`、`y` を足して、いまの `connect` へ渡す。`result` に渡す定義の id も、その写しの id。
- [ ] **Step 3: `scripts/test.sh` が通ることを確かめて、コミット。** `feat(api): 線を引いたとき、合う汎用のケーブルを自動ではさむ`

### Task 6: 直接つなぐに変える、直接の線にケーブルをはさむ（サーバ）

**Files:**
- Modify: `api/src/Places/Connections.php`、`ConnectionController.php`、`api/src/Kernel.php`
- Test: `api/tests/Places/BypassEndpointTest.php`、`ViaEndpointTest.php`、`api/tests/Places/ConnectionLockOrderTest.php`

**Interfaces:**
- Produces: `Connections::bypass(int $itemId, int $ownerId): array{connection:int, removed_item_id:?int}`。`Connections::insertCable(int $connectionId, int $ownerId, array $via, ?int $diagramId): Written`（`Written` は `connect` と同じ形）。どちらも、対象が無い・ほかの人のものなら `\OutOfBoundsException`、条件に合わなければ `InvalidConnection`。
- Produces: 経路 `POST /items/{id}/bypass` → 200 `{"connections":[Connection],"removed_item_id":int|null}`。`POST /connections/{id}/via` → 201（つなぐ API と同じ形の応答）。
- 誤りの文：両端がつながった 2 ポートのケーブルでない → 422 `fields.item` に `Connections::SWAP_ITEM_MESSAGE`。両隣が同じ実物 → 422 `fields.item` に `ConnectionController::SAME_ITEM_MESSAGE`。`via` の誤りは、つなぐ API と同じ欄と文。ケーブルの端につながった結線（直接の線でない）に `via` → 422 `fields.connection` に「ケーブルをはさめるのは、直接の線だけです」。

- [ ] **Step 1: 失敗するテストを書く。**
  - `BypassEndpointTest`：汎用の写しから自動で入ったケーブル（名前なし、長さなし）→ 両隣が直接つながり、結線は 1 件、ケーブルの実物は消え（`removed_item_id`）、どの図の `diagram_items` からも消える。直接の結線の `warning` は、いまの端子から計算される（HDMI メスどうしなら `gender`）。同じケーブルに、名前を入れてある → 実物は残り（`removed_item_id` が `null`）、どこにもつながっておらず、載っていた図に残る。長さだけ入れてある → 残る。自分で登録したケーブル → 残る。汎用の写しを直したもの（取り込み元は汎用のまま）で、名前なし・長さなし → 消える。片方だけつながったケーブル、3 ポートのケーブル、機器 → 422。両隣が同じ実物 → 422 で、何も変わらない。ほかの人の実物、無い id → 404。
  - `ViaEndpointTest`：直接の線に、この場所のつながっていないケーブル（`item_id`）→ 元の結線が消え、2 件でき、端は形とオス・メスの合うほうへさす。定義から（`definition_id`、`x`、`y`、`diagram_id`）→ 実物ができ、図に載る。`diagram_id` なし → 422。つながっているケーブル、3 ポート、ほかの人の定義 → 422 `fields.via` で、元の結線は残る。実物が 300 個 → 409 `TOO_MANY` で、元の結線は残る。ケーブルの端の結線に → 422 `fields.connection`。ほかの人の結線 → 404。
  - `ConnectionLockOrderTest` に足す：どちらも、トランザクションの最初の文が場所の行の `FOR UPDATE`。対象の読み直しと、定義の読み（`FOR SHARE`）は、その後。
- [ ] **Step 2: 実装する。** 「汎用の写しか」は、実物の定義の `source_definition_id` の先の `generic_key` が `NULL` でないか（隠された汎用の定義でも、汎用）。実物を消すのは、いまの削除と同じ文の並び（結線と、図に載せた行は、外部キーで消える）。`insertCable` は、`connect` の検査と作る部分を、共通の private の関数にして使う（丸写しにしない）。
- [ ] **Step 3: `scripts/test.sh` が通ることを確かめて、コミット。** `feat(api): ケーブルの線を直接に変える、直接の線にケーブルをはさむ`

### Task 7: 線を引いたら、すぐつながる（画面）

**Files:**
- Delete: `web/src/places/diagram/ConnectDialog.tsx`、`ConnectDialog.test.tsx`、`useDialogFocus.ts`（ほかで使っていなければ）
- Modify: `web/src/places/types.ts`、`api.ts`、`web/src/places/diagram/Editor.tsx`、`DiagramSelectionTab.tsx`、`SelectionPanel.tsx`、`useDiagramActions.ts`、`notices.ts`、`useConnecting.ts`、`web/src/places/workspace/usePanel.ts`、`web/src/api/session.ts`、`web/src/index.css`
- Test: `Editor.test.tsx`、`SelectionPanel.test.tsx`、`useDiagramActions.test.tsx`、`notices.test.ts`、`web/src/places/DiagramPage.test.tsx`
- Modify: `e2e/tests/flow.ts`、`diagram.spec.ts`、`diagrams.spec.ts`、`filter.spec.ts`、`plan.spec.ts`、`panel.spec.ts`

**Interfaces:**
- Consumes: Task 5、6 の API。
- Produces: `Via` に `{ auto: true; x: number; y: number }` を足す。`bypassCable(itemId: number): Promise<{ connections: Connection[]; removed_item_id: number | null }>`、`insertCable(connectionId: number, via: ViaItem | ViaNew, diagramId: number): Promise<ConnectResult>`（`places/api.ts`）。
- Produces: `DiagramActions.connect(ends: { a: End; b: End }, at: { x: number; y: number }): Promise<Outcome>`（いつも自動）。`DiagramActions.bypass(line: Line): Promise<Outcome>`、`DiagramActions.insertCable(line: Line, pick: SwapWith, at: { x: number; y: number }): Promise<Outcome>`。`DiagramActions.joined: number[] | null`（つないだばかりの結線の id。図が、その線を選び終えたら `clearJoined()`）。
- 文：ケーブルが入ったときの知らせ `cableInsertedText(title) = `${title} をはさんでつなぎました``。同じ実物で合うものが無いときは、サーバの文を、知らせの場所に出す。

- [ ] **Step 1: 失敗するテストを書く。**
  - `Editor.test.tsx`：端子から端子へ引くと、選ぶ画面を出さずに、`via` が `auto`、位置が両端の箱の中ほど（`cableMidpoint`）の要求が 1 回送られる。送っている間にもう一度引いても、2 回目は送らない。成功して取り直すと、つないだ線が選ばれ、「選択」のタブに、その線の内容が出る（狭い画面でも、パネルが開く）。失敗（422 の文、409）は、知らせの場所に出て、図は元のまま。
  - `useDiagramActions.test.tsx`、`notices.test.ts`：応答に `item` があるとき、知らせに「HDMI ケーブル をはさんでつなぎました」。`item` が無く警告も無いとき、知らせは出ない。警告つきの直接は、これまでの文。種類で絞っている間の「いまの絞り込みでは表示されません」は、これまでどおり。
  - `SelectionPanel.test.tsx`：ケーブルの線に「直接つなぐに変える」が出る。両端が同じ実物のときは、出ない。押すと `bypass` が呼ばれ、終わるとパネルが閉じる。手がかりの文「汎用のケーブルで、名前も長さも入れていないものは、一緒に消えます。ほかのケーブルは、つながっていない実物として残ります」。直接の線に「ケーブルをはさむ」が出て、押すとケーブルを選ぶ一覧（`CableChooser`）が開き、選ぶと `insertCable` が呼ばれる。「ケーブルを替える」「外す」「ケーブルごと消す」「線を消す」は、これまでどおり。
  - 書きかけの保護：区切り 7 で入れた、つなぎ方を選ぶ間に書きかけを隠して残す仕組み（`Activity`）は、選ぶ画面が無くなるので外す。代わりに、「選択」のタブで名前や長さを書きかけのまま、別の端子どうしをつないだとき、書きかけが消えることを、テストに書いて、どう扱ったか（消える前に確かめる・そのまま消す）を報告に書く。**迷ったら、止まって尋ねる。**
- [ ] **Step 2: 実装する。** `connecting` の状態と、それに関わる引数、コメントを消す。つないだ後の線の選び方は、区切り 7 の `placed`（置いたばかりの実物を見せる）と同じ道を使う。
- [ ] **Step 3: e2e を直す。** `flow.ts` の、線を引いて「直接つなぐ」を押す補助を、線を引くだけに替える。既存の spec で、ケーブルを選んではさんでいた所は、「線を引く → 線を選ぶ → ケーブルを替える」か「直接の線 → ケーブルをはさむ」に書き換える。確かめる内容は減らさない。足すもの：HDMI メスどうしを引くと、汎用の HDMI ケーブルが入り、線のラベルに名前が出て、「選択」に長さの欄が出る。長さを入れて保存すると、ラベルに出る。「直接つなぐに変える」で、直接の線になり、警告が出る。自分の定義の一覧に「HDMI ケーブル」が 1 つ増えている。もう 1 組つないでも、増えない。
- [ ] **Step 4: 画像を撮る**（つないだ直後の「選択」のタブ、ケーブルの線と直接の線のパネル。幅 1280 と 390、明るい・暗い）。
- [ ] **Step 5: 最初に読み込む JavaScript が上限以下であること、`scripts/test.sh` が通ることを確かめて、コミット。** `feat(web): 線を引くと、合うケーブルを自動ではさんでつなぐ`

### Task 8: 全体の見直し、確認用の環境、記録

- [ ] **Step 1: ブランチ全体のレビュー**（Review Focus の 5 点と、持ち越しの仕分け。`.superpowers/sdd/carried/section-7-triage.md` の「区切り 8」の項が済んだかも見る）。直しは 1 回、再確認は 1 回。
- [ ] **Step 2: 最後の HEAD で `scripts/test.sh` と `scripts/rehearse-deploy.sh`。実名の検査**（`.private-names` の値が、差分、コミットの文、管理下のファイルに 0 件）。
- [ ] **Step 3: 利用者に、push の承認を尋ねる。** push の後、GitHub Actions（PHP 8.3・8.4・8.5、web、deploy-tool、dist）を見る。
- [ ] **Step 4: 利用者に、確認用の環境へのデプロイの承認を尋ねる。** `scripts/deploy.sh staging --yes`。`0018`、`0019` が適用され、`generic.created` が一覧の件数であること、デプロイ後の確認がすべて OK であることを見る。**デプロイの前に、利用者に伝える**：区切り 7 までに作った定義・場所は、そのまま残る。探す画面の先頭に、汎用の定義が並ぶ。線を引いたときの動きが変わる。
- [ ] **Step 5: 利用者に、ブラウザで見てもらう点を渡す**（PC とスマホ：汎用の定義を探す・取り込む、型番だけ・ポートの名前なしで登録する、向きの言葉、線を引くとケーブルが入る、入ったケーブルに長さを入れる・替える・直接に変える、直接の線にケーブルをはさむ、実物がある定義の種類を変えようとする）。
- [ ] **Step 6: 設計書 9.3 に実測を書く。`docs/journal/08-easy-definitions.md` と `articles/08-easy-definitions.md`（Git 管理外）を書く。CLAUDE.md の「文書」に、この計画を足す。**
- [ ] **Step 7: 利用者に、main へのマージの承認を尋ねる。** 本番には出さない。
