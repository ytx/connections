import { expect, type Locator, type Page } from '@playwright/test'

// 図（React Flow）の中を測る・動かす補助。結線図（diagram.spec.ts）と配置図（plan.spec.ts）で使う。
// frame は図の枠（role="region"。「結線図」か「配置図」）

// 要素の中心（画面の座標）。図の枠の中に見えていること（枠の外や、ページの見えていない所を押さないように）
export async function centerIn(frame: Locator, l: Locator) {
  // 図は、線が増えた後などに、次のフレームで全体を収め直す。動き終わるまで待つ
  // （測った直後に図が動くと、古い位置を押してしまう。続けて 2 回、同じ位置なら止まったと見る）
  let prev = ''
  await expect
    .poll(async () => {
      const now = JSON.stringify(await l.boundingBox())
      const same = now === prev
      prev = now
      return same
    }, '要素の位置が止まる')
    .toBe(true)
  const r = await l.boundingBox()
  const f = await frame.boundingBox()
  const viewport = l.page().viewportSize()
  if (!r || !f || !viewport) throw new Error('要素が描かれていません')
  const p = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  const inside = (q: typeof p, b: { x: number; y: number; width: number; height: number }) =>
    q.x >= b.x && q.x <= b.x + b.width && q.y >= b.y && q.y <= b.y + b.height
  expect(inside(p, f) && inside(p, { x: 0, y: 0, ...viewport }), '図の枠の中に見えている').toBe(true)
  return p
}

// 図を開いた直後の、最初の収め（全体を収める）が済むまで待つ。図は、収め終えると、枠に data-fitted="true" を付ける
// （Plan.tsx、useDiagramView.ts）。箱が DOM に出た後、収める前の位置を測って押さないように（固定の待ち時間を使わない）
export async function waitFitted(frame: Locator) {
  await expect(frame).toHaveAttribute('data-fitted', 'true')
}

// 図の枠をページの真ん中へ（図の高さは画面より低い。上に何かが開くと、図が画面の下へ押し出されるため）
export async function showFrame(frame: Locator) {
  await frame.evaluate((el) => el.scrollIntoView({ block: 'center' }))
}

// マウスで押して、数段に分けて動かし、離す（固定の待ち時間を使わない）
export async function dragIn(page: Page, frame: Locator, from: Locator, to: Locator | { dx: number; dy: number }) {
  await showFrame(frame)
  const a = await centerIn(frame, from)
  const b = 'dx' in to ? { x: a.x + to.dx, y: a.y + to.dy } : await centerIn(frame, to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 })
  await page.mouse.move(b.x, b.y, { steps: 5 })
  // 引いている間に、図が動くことがある（端の近くから引くと、React Flow が図を自動で送る。遅い機械ほど、大きく動く）。
  // 行き先が端子なら、離す前に測り直して、動いていたら追う（人も、動いた端子を追う）
  if (!('dx' in to)) {
    let at = b
    for (let i = 0; i < 5; i++) {
      const now = await centerIn(frame, to)
      if (Math.abs(now.x - at.x) < 1 && Math.abs(now.y - at.y) < 1) break
      at = now
      await page.mouse.move(at.x, at.y, { steps: 2 })
    }
  }
  await page.mouse.up()
}

// 箱の位置（図の座標）。React Flow は箱を transform で置くので、その値を読む
export async function expectBoxAt(b: Locator, x: number, y: number) {
  await expect(b).toHaveCSS('transform', `matrix(1, 0, 0, 1, ${x}, ${y})`)
}

// いま描かれている箱の位置（図の座標）。transform の matrix(1, 0, 0, 1, x, y) から読む
export async function boxAt(b: Locator): Promise<{ x: number; y: number }> {
  const m = await b.evaluate((el) => getComputedStyle(el).transform)
  const v = /^matrix\(1, 0, 0, 1, (-?[\d.]+), (-?[\d.]+)\)$/.exec(m)
  if (!v) throw new Error(`箱の位置を読めません: ${m}`)
  return { x: Number(v[1]), y: Number(v[2]) }
}

// ---- 結線図の中を探す（役割と名前、アプリが付けた title で。React Flow の内部のクラス名には頼らない） ----

export const diagram = (page: Page) => page.getByRole('region', { name: '結線図', exact: true })
// 箱（node）。名前は「機器: PC」の形
export const box = (page: Page, name: string) => diagram(page).getByRole('group', { name, exact: true })
// 線（edge）。名前は「A の P — B の Q（ケーブル: …）」の形。箱の名前には「 — 」が無い
export const lines = (page: Page) => diagram(page).getByRole('group', { name: / — / })
export const line = (page: Page, name: string) => diagram(page).getByRole('group', { name, exact: true })
// 端子。title は「表示名（空き）」か「表示名（つながっています）」（ItemNode.tsx）
export const freePort = (b: Locator, label: string) => b.getByTitle(`${label}（空き）`, { exact: true })
export const takenPort = (b: Locator, label: string) => b.getByTitle(`${label}（つながっています）`, { exact: true })

// ---- 枠（web/src/app/AppShell.tsx）。上の帯に、ロゴ、ページの道具（navigation「場所」）、メニュー（☰） ----

// 上の帯の全体（ロゴとメニューを含む）
export const banner = (page: Page) => page.getByRole('banner')

// 上の帯の、ページの道具（場所の名前、結線図・配置図の切り替え、図や部屋のメニュー、絞り込み）
export const bar = (page: Page) => page.getByRole('navigation', { name: '場所' })

// 「結線図」「配置図」の切り替えのリンク。広い画面は上の帯（navigation「場所」）、幅 768 px 未満は下の帯（navigation「図の切り替え」）
export const viewLink = (page: Page, name: '結線図' | '配置図') =>
  page.getByRole('navigation', { name: /^(場所|図の切り替え)$/ }).getByRole('link', { name, exact: true })

// 幅 768 px 未満の下の帯（切り替えと、パネルのタブ）。広い画面には無い
export const bottomBar = (page: Page) => page.locator('.bottom-bar')

// 帯の場所の名前のボタン（見出しの中。押すと場所のモーダル）
export const placeButton = (page: Page) => bar(page).getByRole('heading', { level: 1 }).getByRole('button')

export const placesDialog = (page: Page) => page.getByRole('dialog', { name: '場所' })
export const settingsDialog = (page: Page) => page.getByRole('dialog', { name: '設定' })

// 場所のモーダルを開く（帯の場所の名前から）
export async function openPlacesModal(page: Page): Promise<Locator> {
  await placeButton(page).click()
  await expect(placesDialog(page)).toBeVisible()
  return placesDialog(page)
}

// 帯の右の端のメニュー（☰）を開いて、メニュー（role="menu"）を返す
export async function openMainMenu(page: Page): Promise<Locator> {
  await banner(page).getByRole('button', { name: 'メニュー', exact: true }).click()
  const menu = page.getByRole('menu', { name: 'メニュー' })
  await expect(menu).toBeVisible()
  return menu
}

// メニュー（☰）から、設定のモーダルを開く
export async function openSettings(page: Page): Promise<Locator> {
  const menu = await openMainMenu(page)
  await menu.getByRole('menuitem', { name: '設定' }).click()
  await expect(settingsDialog(page)).toBeVisible()
  return settingsDialog(page)
}

// 案内の画面（鍵が無いとき）の「はじめる」
export const startButton = (page: Page) => page.getByRole('button', { name: 'はじめる' })

// ---- 図の画面の骨組み（左のパネル。web/src/places/workspace/） ----

// 帯のメニューのボタン（label は「結線図を選ぶ」「部屋を選ぶ」「種類で絞る」）。ボタンの名前は「label：いまの値」
// （いまの値が無ければ label だけ）なので、名前の前の部分で探す。ほかのボタンには当たらない
export const barMenu = (page: Page, label: string) => bar(page).getByRole('button', { name: new RegExp(`^${label}(：|$)`) })

// 結線図・部屋の管理のモーダル（?m=manage）。view は、いま見ているほう
export const manageDialog = (page: Page, view: 'diagram' | 'plan') => page.getByRole('dialog', { name: view === 'diagram' ? '結線図を管理' : '部屋を管理' })

// 管理のモーダルの、名前（押すと移るボタン）が name の行
export const manageRow = (dialog: Locator, name: string) => dialog.getByRole('listitem').filter({ has: dialog.page().getByRole('button', { name, exact: true }) })

// 帯の図・部屋のメニューの最後の「結線図を管理…」「部屋を管理…」で、管理のモーダルを開く
export async function openManage(page: Page, view: 'diagram' | 'plan'): Promise<Locator> {
  const noun = view === 'diagram' ? '結線図' : '部屋'
  await barMenu(page, `${noun}を選ぶ`).click()
  await bar(page).getByRole('button', { name: `${noun}を管理…`, exact: true }).click()
  await expect(manageDialog(page, view)).toBeVisible()
  return manageDialog(page, view)
}

// 帯のメニュー（label）を開いて、項目のリンク（name）を押す
export async function pickFromBar(page: Page, label: string, name: string) {
  await barMenu(page, label).click()
  await bar(page).getByRole('list', { name: label }).getByRole('link', { name, exact: true }).click()
}

// 結線図の箱の全部（機器、ケーブル、アダプタ）
export const boxes = (page: Page) => diagram(page).getByRole('group', { name: /^(機器|ケーブル|アダプタ): / })

// ページが縦にも横にもスクロールしない（図の画面は、帯とパネルと図の枠で、画面にちょうど収まる）
export const noPageScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight && document.documentElement.scrollWidth <= window.innerWidth)

// キーボードの Tab だけで、target にフォーカスが来るまで進む（back なら Shift+Tab で戻る。max 回まで。来なければ落とす）
export async function tabUntil(page: Page, target: Locator, o: { back?: boolean; max?: number } = {}) {
  for (let i = 0; i < (o.max ?? 30); i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press(o.back ? 'Shift+Tab' : 'Tab')
  }
  await expect(target).toBeFocused()
}

export const sidePanel = (page: Page) => page.getByRole('complementary', { name: 'パネル' })

// パネルのタブ（幅 768 px 未満の下の帯の「一覧」「詳細」だけ。広い画面にタブの並びは無く、上の段は見出し「一覧」の付いたまとまり）
export const panelTabs = (page: Page) => page.getByRole('tablist', { name: 'パネルのタブ' })
export const panelTab = (page: Page, name: string) => panelTabs(page).getByRole('tab', { name, exact: true })

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 768

// 一覧（実物の一覧と、その上の入力）。広い画面ではパネルの上の段（見出し「一覧」の付いたまとまり）、幅 768 px 未満では「一覧」のタブの中身
export const listPane = (page: Page) =>
  isNarrow(page)
    ? sidePanel(page).getByRole('tabpanel', { name: '一覧', exact: true })
    : sidePanel(page).getByRole('region', { name: '一覧', exact: true })

// 詳細（選んだものの内容）。広い画面ではパネルの下の段（名前「詳細」のまとまり）の、見出し「詳細」の帯を除いた中身、
// 幅 768 px 未満では「詳細」のタブの中身（どちらも、同じ要素）
export const detailPane = (page: Page) =>
  isNarrow(page)
    ? sidePanel(page).getByRole('tabpanel', { name: '詳細', exact: true })
    : sidePanel(page).getByRole('region', { name: '詳細', exact: true }).locator('.side-panel-content')

// 選んだものが、詳細に出ている（広い画面：下の段が見えている。幅 768 px 未満：「詳細」のタブに切り替わって開いている）
export async function expectDetailShown(page: Page) {
  if (isNarrow(page)) {
    await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
    await expect(panelTab(page, '詳細')).toHaveAttribute('aria-expanded', 'true')
  }
  await expect(detailPane(page)).toBeVisible()
}

// 何も選んでいないときの詳細の、焦点の置き場（文は読み上げだけ）
export const emptyTarget = (page: Page) => detailPane(page).locator('.panel-empty-target')

// 焦点が、何も選んでいないときの詳細にあり、目に見える（キーボードで操作した後）。
// 置き場は 1 px の文ではなく、詳細の幅と高さいっぱいで、焦点の輪（outline）は、詳細の見えている範囲の内側に出る
export async function expectEmptyFocusVisible(page: Page) {
  const target = emptyTarget(page)
  await expect(target).toBeFocused()
  const pane = await detailPane(page).boundingBox()
  const r = await target.boundingBox()
  if (!pane || !r) throw new Error('詳細が描かれていません')
  expect(r.width, '置き場の幅').toBeGreaterThan(pane.width * 0.8)
  expect(r.height, '置き場の高さ').toBeGreaterThan(pane.height * 0.5)
  expect(r.y + r.height, '置き場の下の端は、詳細の中').toBeLessThanOrEqual(pane.y + pane.height + 1)
  const outline = await target.evaluate((el) => {
    const s = getComputedStyle(el)
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset), visible: el.matches(':focus-visible') }
  })
  expect(outline.visible, ':focus-visible').toBe(true)
  expect(outline.style).toBe('solid')
  expect(outline.width).toBeGreaterThanOrEqual(2)
  // 輪は内側（巻く入れ物に切られない）
  expect(outline.offset).toBeLessThanOrEqual(-outline.width)
}

// 左のパネルの「一覧」か「詳細」を見せる。たたんであれば、開いてから選ぶ。
// 広い画面はタブではなく、上の段（一覧）と下の段（詳細）が、開いていれば、いつも見えているので、パネルを開くだけ。
// 幅 768 px 未満（下から出す形）では、タブを押すとパネルが開く。開いているタブを押すと閉じるので、そのときは押さない
export async function openTab(page: Page, name: '一覧' | '詳細') {
  const panel = sidePanel(page)
  const opener = panel.getByRole('button', { name: 'パネルを開く' })
  if (!isNarrow(page)) {
    if (await opener.isVisible()) await opener.click()
    await expect(name === '詳細' ? detailPane(page) : listPane(page)).toBeVisible()
    return
  }
  const tab = panelTab(page, name)
  if ((await opener.isVisible()) && !(await tab.isVisible())) await opener.click()
  const shown = (await tab.getAttribute('aria-selected')) === 'true' && (await tab.getAttribute('aria-expanded')) !== 'false'
  if (!shown) await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('tabpanel', { name, exact: true })).toBeVisible()
}

// 幅 768 px 未満で、パネルが閉じている（選んだタブは保ったまま、aria-expanded="false"。中身は見えない）
export async function expectSheetClosed(page: Page) {
  await expect(panelTabs(page).getByRole('tab', { selected: true })).toHaveAttribute('aria-expanded', 'false')
  // 閉じたパネル（aside）は display:none（役目では探せない）。要素はあって（toBeHidden は 0 個でも通るので、先に数を）、見えないことを確かめる
  await expect(page.locator('aside.side-panel')).toHaveCount(1)
  await expect(page.locator('aside.side-panel')).toBeHidden()
}

// 線を引くと、すぐつながる。合う汎用のケーブルがあれば、サーバが自動ではさみ、その線が「詳細」に出る。
// 直接の線にしたいときは、続けて、これを呼ぶ（「直接つなぐに変える」。汎用のケーブルで、名前も長さも無いものは、一緒に消える）
export async function makeDirect(page: Page) {
  const chosen = sidePanel(page).getByRole('region', { name: '選んだもの' })
  await expect(chosen.getByRole('heading', { name: /^ケーブル / })).toBeVisible()
  await chosen.getByRole('button', { name: '直接つなぐに変える' }).click()
  await expect(chosen).toHaveCount(0)
}

// 下から出したパネルを閉じる（幅 768 px 未満で、パネルが図の下半分を覆っているとき。図の中を押す前に使う）。
// パネルの上の端の「パネルをたたむ」で閉じる。横に置く形（広い画面）では、何もしない
export async function closeSheet(page: Page) {
  const viewport = page.viewportSize()
  if (!viewport || viewport.width >= 768) return
  const closer = sidePanel(page).getByRole('button', { name: 'パネルをたたむ' })
  if (await closer.isVisible()) await closer.click()
  await expectSheetClosed(page)
}

// 箱の中心が、図の枠（いまの大きさ）の中に見えていて、押せるか（その点の要素が、箱か、箱の中の要素）。
// 幅 390 で、パネルを引き出した後に、選んだ箱や置いた箱が、パネルや枠の外に隠れていないことを確かめる
export async function pressable(frame: Locator, b: Locator): Promise<boolean> {
  const f = await frame.boundingBox()
  if (!f) return false
  return b.evaluate((el, f) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    if (x < f.x || x > f.x + f.width || y < f.y || y > f.y + f.height) return false
    const hit = document.elementFromPoint(x, y)
    return hit !== null && el.contains(hit)
  }, f)
}

// 箱を引いて動かすだけでは、パネルを開かない（幅 768 px 未満）・上の段を変えない（広い画面。「一覧」のまま）。
// 詳細は空のまま（選び方の案内 empty は、読み上げだけ）。その後、同じ箱（grip）を押すと、詳細に出て（幅 390 では「詳細」に
// 切り替わって開き）、見出し（heading）が出る。広い画面では、上の段の「一覧」は出たまま。
// moved は、箱が動いたことを確かめる。結線図（diagram.spec.ts）と配置図（plan.spec.ts）で使う
export async function expectDragKeepsPanel(
  page: Page,
  frame: Locator,
  grip: Locator,
  o: { moved: () => Promise<void>; empty: string; heading: string },
) {
  const panel = sidePanel(page)
  const chosen = page.getByRole('region', { name: '選んだもの' })
  const narrow = isNarrow(page)
  // 閉じたパネル（幅 390）か、「一覧」のタブ（広い画面）から始める
  const settle = async () => {
    if (narrow) await closeSheet(page)
    else await openTab(page, '一覧')
  }

  await settle()
  await dragIn(page, frame, grip, { dx: 60, dy: 80 })
  await o.moved()
  if (narrow) await expectSheetClosed(page)
  else await expect(listPane(page)).toBeVisible()
  await expect(chosen).toHaveCount(0)
  // 詳細を見ると、空（選び方の案内は、読み上げだけ）
  await openTab(page, '詳細')
  await expect(detailPane(page).getByText(o.empty, { exact: true })).toHaveClass(/visually-hidden/)
  await expect(detailPane(page)).toHaveText(o.empty)
  await expect(chosen).toHaveCount(0)

  // 元の形に戻して、同じ箱を押す → 選ばれて、詳細に出る（幅 390 では「詳細」に切り替わって開く。広い画面では「一覧」のまま）
  await settle()
  await grip.click()
  await expectDetailShown(page)
  if (!narrow) await expect(listPane(page)).toBeVisible()
  await expect(detailPane(page).getByRole('region', { name: '選んだもの' }).getByRole('heading', { name: o.heading })).toBeVisible()
  if (narrow) await expect(panel.getByRole('button', { name: 'パネルをたたむ' })).toBeVisible()
}

// ---- 一覧の上の入力（足す。web/src/places/workspace/AddBox.tsx） ----

export const addInput = (page: Page) => listPane(page).getByRole('combobox', { name: '足す', exact: true })
export const addCandidates = (page: Page) => listPane(page).getByRole('listbox', { name: '候補' })
// 候補（題名で探す。名前は「種類 題名 ポート n」）
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// group を渡すと、その群（「自分の定義」「汎用」「みんなの定義」）の中だけを探す
export const addCandidate = (page: Page, title: string, group?: '自分の定義' | '汎用' | 'みんなの定義') =>
  (group ? addCandidates(page).getByRole('group', { name: group, exact: true }) : addCandidates(page)).getByRole('option', {
    name: new RegExp(`^(機器|ケーブル|アダプタ) ${escapeRe(title)} ポート`),
  })

// 一覧の上の入力に言葉を打ち、題名の候補を選んで足す（結線図なら図に載せ、配置図なら部屋の真ん中に置く）。
// 足し終わって、「○○ を足しました」が出るのを待つ
// 候補は「自分の定義」の群から選ぶ（ほかのテストが公開した同じ名前の定義や、汎用の定義と混ざらないように）
export async function addFromBox(page: Page, title: string, query = title) {
  await openTab(page, '一覧')
  await addInput(page).fill(query)
  const option = addCandidate(page, title, '自分の定義')
  await expect(option).toHaveCount(1)
  await option.click()
  await expect(listPane(page).getByRole('status').filter({ hasText: 'を足しました' })).toContainText(`${title} を足しました`)
}

// ---- 定義（メニュー ☰ の「定義」のモーダル。web/src/definitions/DefinitionsModal.tsx。定義の内容は、その上に積むモーダル） ----

// 「定義」のモーダル（題名「定義」。読み込み中のモーダルも同じ題名なので、中身の「自分の定義」の節で見分ける）
export const defsDialog = (page: Page) => page.getByRole('dialog', { name: '定義', exact: true }).filter({ has: page.getByRole('region', { name: '自分の定義', exact: true }) })
// 「定義」のモーダルの、自分の定義の節（「自分の定義」）と、ほかの人の定義の節（「探して取り込む」）
export const defSection = (page: Page) => defsDialog(page).getByRole('region', { name: '自分の定義', exact: true })
export const catalogSection = (page: Page) => defsDialog(page).getByRole('region', { name: '探して取り込む', exact: true })

// メニュー（☰）の「定義」で、定義のモーダルを開く（開いていれば、そのまま）。自分の定義の節を返す
// （URL が ?m=defs なら、もう開いている。読み込み直した直後は、まだ描かれていないので、URL で見分ける）
export async function openDefinitions(page: Page): Promise<Locator> {
  if (new URL(page.url()).searchParams.get('m') !== 'defs') {
    const menu = await openMainMenu(page)
    await menu.getByRole('menuitem', { name: '定義', exact: true }).click()
  }
  await expect(defSection(page)).toBeVisible()
  return defSection(page)
}

// 定義のモーダルを開き、「探して取り込む」の節を返す（折り畳みは無い）
export async function openCatalog(page: Page): Promise<Locator> {
  await openDefinitions(page)
  await expect(catalogSection(page)).toBeVisible()
  return catalogSection(page)
}

// 自分の定義の行（題名のリンクで探す）
export const defRow = (page: Page, title: string) =>
  defSection(page).getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) })

// 図の上のモーダル（名前は見出し。定義の内容なら題名、登録なら「定義を登録」）
export const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })

// 自分の定義の内容を、「定義」のモーダルの一覧の題名から開く（定義のモーダルの上に積む。閉じると、定義のモーダルへ戻る）
export async function openDefinition(page: Page, title: string): Promise<Locator> {
  await (await openDefinitions(page)).getByRole('link', { name: title, exact: true }).click()
  await expect(dialog(page, title)).toBeVisible()
  return dialog(page, title)
}

// 押せる範囲の縦の長さ（px）。要素の横の真ん中で、上下に 1 px ずつ、その点の一番上の要素（elementFromPoint）が、
// この要素か、その中のもの（::after などの疑似要素も、この要素として返る）かを調べて数える
export async function pressableHeight(l: Locator): Promise<number> {
  return l.evaluate((el) => {
    // 押せる範囲は、要素の上下にはみ出す。画面の端で切れないよう、真ん中へ
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    const x = r.left + Math.min(r.width / 2, 20)
    let n = 0
    for (let y = Math.floor(r.top - 40); y <= Math.ceil(r.bottom + 40); y++) {
      const hit = document.elementFromPoint(x, y)
      if (hit !== null && el.contains(hit)) n++
    }
    return n
  })
}

// その点（要素の左上からの位置。負や、幅・高さを超えてもよい）で押したときに反応するもの（elementFromPoint）が、target か、その中のものか
export async function hitsAt(base: Locator, at: { x: number; y: number }, target: Locator): Promise<boolean> {
  await base.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = await base.boundingBox()
  if (!box) throw new Error('要素が描かれていません')
  const handle = await target.elementHandle()
  return base.page().evaluate(
    ({ x, y, el }) => {
      const hit = document.elementFromPoint(x, y)
      return hit !== null && el !== null && el.contains(hit)
    },
    { x: box.x + at.x, y: box.y + at.y, el: handle },
  )
}

// 幅 768 px 未満では、押せる範囲の縦の長さが 44 px 以上（指で押せる大きさ）。広い画面では確かめない
export async function expectTouchHeight(l: Locator) {
  if ((l.page().viewportSize()?.width ?? 0) >= 768) return
  await expect(l).toBeVisible()
  expect(await pressableHeight(l), '押せる範囲の高さが 44 px 以上').toBeGreaterThanOrEqual(44)
}
