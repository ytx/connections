import type { Locator, Page } from '@playwright/test'
import {
  test,
  expect,
  addItem,
  connect,
  createDefinition,
  createPlace,
  getDefinition,
  getGraph,
  portOf,
  positionOn,
  type DefinitionOver,
} from './fixtures'
import {
  box,
  boxAt,
  centerIn,
  addFromBox,
  addInput,
  closeSheet,
  defsDialog,
  dialog,
  diagram,
  dragIn,
  expectBoxAt,
  detailPane,
  expectDetailShown,
  expectDragKeepsPanel,
  expectEmptyFocusVisible,
  freePort,
  tabUntil,
  line,
  lines,
  openDefinition,
  openDefinitions,
  openTab,
  expectSheetClosed,
  listPane,
  panelTab,
  pressable,
  showFrame,
  sidePanel,
  takenPort,
  waitFitted,
} from './flow'

// ---- 準備に使う定義（API で登録する） ----

const PC: DefinitionOver = {
  name: 'PC',
  ports: [
    { label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' },
    { label: 'LAN', shape: 'rj45', gender: 'female', standard: '' },
  ],
}
const MONITOR: DefinitionOver = {
  name: 'モニター',
  ports: [
    { label: 'HDMI 入力', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' },
    { label: 'USB-C', shape: 'usb-c', gender: 'female', standard: '' },
  ],
}
const PLAYER: DefinitionOver = {
  name: 'ゲーム機',
  ports: [{ label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' }],
}
const RECORDER: DefinitionOver = {
  name: 'レコーダー',
  ports: [{ label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' }],
}
const ROUTER: DefinitionOver = {
  name: 'ルーター',
  ports: [{ label: 'LAN 1', shape: 'rj45', gender: 'female', standard: '' }],
}
const cable = (name: string, cm: number): DefinitionOver => ({
  kind: 'cable',
  name,
  cable_length_cm: cm,
  ports: [
    { label: '端 1', shape: 'hdmi', gender: 'male', standard: '' },
    { label: '端 2', shape: 'hdmi', gender: 'male', standard: '' },
  ],
})

// 画面の文（web/src/places/diagram/notices.ts、labels.ts、web/src/api/session.ts の定数と同じ）
const DIRECTION_NOTICE = '出力どうしがつながっています。つないだままにできます'
const SHAPE_WARNING = '端子の形が合いません'
const PORT_TAKEN = 'そのポートは、すでにつながっています'

// 図の中を探す補助（diagram、box、lines、line、freePort、takenPort）と、測る・動かす補助、
// 左のパネルの補助（sidePanel、openTab、closeSheet）は flow.ts
// 実物の一覧の行（左のパネルの「一覧」のタブ。先に openTab(page, '一覧') で開く）
const listRows = (page: Page) => page.getByRole('region', { name: '実物', exact: true }).getByRole('listitem')
// 警告の印（⚠。読み上げは「警告があります」）のある行
const warnedRows = (page: Page) => listRows(page).filter({ has: page.getByRole('img', { name: '警告があります' }) })
// 「一覧」のタブを開いて、実物の一覧の行
async function openListRows(page: Page) {
  await openTab(page, '一覧')
  return listRows(page)
}
// 選んだものの欄（左のパネルの「詳細」。広い画面では下の段、狭い画面では、選ぶと「詳細」のタブに切り替わる）
const panel = (page: Page) => page.getByRole('region', { name: '選んだもの' })

const center = (l: Locator) => centerIn(diagram(l.page()), l)
const showDiagram = (page: Page) => showFrame(diagram(page))
// 引く前に、引き出したパネル（幅 390）を閉じる。パネルを引き出すと、図の枠が上の半分に縮み、引く両端の箱が
// 枠の外に出ていることがあるため（引いて動かすだけでは、パネルは開かない。それは別のテストで確かめる）
const dragTo = async (page: Page, from: Locator, to: Locator | { dx: number; dy: number }) => {
  await closeSheet(page)
  await dragIn(page, diagram(page), from, to)
}

// 図が開き、箱が count 個描かれ、最初の収めが済むまで待つ
async function openDiagram(page: Page, placeId: number, count: number) {
  await page.goto(`/places/${placeId}`)
  const boxes = diagram(page).getByRole('group', { name: /^(機器|ケーブル|アダプタ): / })
  await expect(boxes).toHaveCount(count)
  if (count > 0) await waitFitted(diagram(page))
}

// 線を選ぶ（線は Tab で止まれる。Enter で選ぶ）
async function selectLine(page: Page, name: string) {
  await line(page, name).focus()
  await page.keyboard.press('Enter')
  await expect(panel(page)).toBeVisible()
}

// 箱の全体が、図の枠の中に描かれているか（画面の座標で比べる）
async function insideFrame(page: Page, b: Locator): Promise<boolean> {
  const r = await b.boundingBox()
  const f = await diagram(page).boundingBox()
  if (!r || !f) return false
  return r.x >= f.x && r.y >= f.y && r.x + r.width <= f.x + f.width && r.y + r.height <= f.y + f.height
}

test('置いて、つなぐ', async ({ page, signIn }) => {
  await signIn(page)
  // 自分のケーブルの名前は、汎用の「HDMI ケーブル」（線を引くと自動で入る）と分ける
  for (const d of [PC, MONITOR, PLAYER, RECORDER, cable('細い HDMI ケーブル', 200)]) await createDefinition(page, d)
  const placeId = await createPlace(page, '居間')

  await page.goto(`/places/${placeId}`)
  await expect(page.getByText('実物を置いてください')).toBeVisible()
  // 左のパネルの「一覧」の上の入力（足す）で、名前を打って候補を選び、続けて 4 台置く。
  // 置くたびに、置いた箱の全体が図の枠の中に見えている（はみ出すなら、図が全体を収め直す）
  for (const [i, name] of ['PC', 'モニター', 'ゲーム機', 'レコーダー'].entries()) {
    await addFromBox(page, name)
    // 置いた後は、入力が空になり、焦点は入力に残る（続けて置ける）
    await expect(addInput(page)).toHaveValue('')
    await expect(addInput(page)).toBeFocused()
    const placed = box(page, `機器: ${name}`)
    await expect(placed).toBeVisible()
    await expect.poll(() => insideFrame(page, placed), `${name} が図の枠の中にある`).toBe(true)
    if (i === 0) {
      // 1 台だけのときも、等倍より大きく描かない（画面の幅 ≦ 箱の本来の幅）。
      // boundingBox は小数、offsetWidth は整数に丸めた値なので、等倍でも 0.5 まで食い違う。1 の許容で比べる
      // （2 倍に描くと、画面の幅は本来の幅の倍になるので、許容があっても見分けられる）
      const shown = (await placed.boundingBox())?.width ?? Infinity
      expect(shown).toBeLessThanOrEqual((await placed.evaluate((el) => (el as HTMLElement).offsetWidth)) + 1)
    }
  }

  // 端子から端子へ引く → すぐつながる（HDMI のメスどうしなので、汎用の HDMI ケーブルが入る）。つないだ線が「詳細」に出る
  const ends = 'PC の HDMI 出力 — モニター の HDMI 入力'
  const status = page.getByRole('group', { name: '結線図の知らせ' }).getByRole('status')
  await dragTo(page, freePort(box(page, '機器: PC'), 'HDMI 出力'), freePort(box(page, '機器: モニター'), 'HDMI 入力'))
  await expectDetailShown(page)
  await expect(detailPane(page).getByRole('heading', { name: 'ケーブル HDMI ケーブル' })).toBeVisible()
  await expect(status).toContainText('HDMI ケーブル をはさんでつなぎました')
  await expect(line(page, `${ends}（ケーブル: HDMI ケーブル）`)).toBeAttached()

  // 「直接つなぐに変える」（キーボードで押す）→ 直接の線（メスどうしなので警告）。汎用のケーブルは、名前も長さも無いので消える。
  // 押した後の焦点は、何も選んでいないときの詳細（の置き場）へ
  await panel(page).getByRole('button', { name: '直接つなぐに変える' }).focus()
  await page.keyboard.press('Enter')
  const directName = `${ends}。注意: オスとメスの組み合わせが合いません`
  await expect(line(page, directName)).toBeAttached()
  await expect(status).toContainText('オスとメスの組み合わせが合っていません。つないだままにできます')
  // 詳細は空。焦点は、詳細いっぱいの置き場にあり、焦点の輪が見える
  await expectEmptyFocusVisible(page)
  await expect(diagram(page).getByRole('group', { name: /^ケーブル: / })).toHaveCount(0)

  // 直接の線を選ぶ →「ケーブルをはさむ」→ 自分のケーブルの定義を選ぶ（キーボードで押す）→ 焦点は、何も選んでいないときの文へ
  await selectLine(page, directName)
  await panel(page).getByRole('button', { name: 'ケーブルをはさむ' }).click()
  const pick = panel(page)
    .getByRole('group', { name: '自分のケーブルの定義から、新しく置く' })
    .getByRole('button', { name: '細い HDMI ケーブル', exact: true })
  await pick.focus()
  await page.keyboard.press('Enter')
  await expectEmptyFocusVisible(page)
  await expect(status).toContainText('細い HDMI ケーブル をはさんでつなぎました')

  const name = `${ends}（ケーブル: 細い HDMI ケーブル（2 m））`
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    await expect(lines(page)).toHaveCount(1)
    await expect(line(page, name)).toBeAttached()
    await expect(diagram(page).getByText('細い HDMI ケーブル（2 m）', { exact: true })).toBeVisible()
    // ケーブルは線に描くので、箱は 4 つのまま
    await expect(diagram(page).getByRole('group', { name: /^ケーブル: / })).toHaveCount(0)
    // 一覧には、実物の全部（箱 4 つと、線に描くケーブル）
    await expect(await openListRows(page)).toHaveCount(5)
    await expect(listRows(page).filter({ hasText: '細い HDMI ケーブル（2 m）' })).not.toHaveClass(/is-off/)
  }
  const graph = await getGraph(page, placeId)
  expect(graph.items).toHaveLength(5)
  expect(graph.connections).toHaveLength(2)
})

test('直接つなぐと、警告', async ({ page, signIn }) => {
  await signIn(page)
  const ids = await Promise.all([PC, MONITOR, PLAYER, RECORDER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  // 2 列に並べる（幅 390 でも、端子が小さくなりすぎないように）
  const at = [
    [0, 0],
    [400, 0],
    [0, 250],
    [400, 250],
  ]
  for (const [i, [x, y]] of at.entries()) await addItem(page, placeId, { definition_id: ids[i].id, x, y })
  await openDiagram(page, placeId, 4)
  const pc = box(page, '機器: PC')
  const monitor = box(page, '機器: モニター')
  const status = page.getByRole('group', { name: '結線図の知らせ' }).getByRole('status')

  // 形の違うポートを引く → 合う汎用のケーブルが無いので、直接つながる → 知らせ。線は残る
  await dragTo(page, freePort(pc, 'LAN'), freePort(monitor, 'USB-C'))
  await expect(panel(page).getByRole('heading', { name: '直接の線' })).toBeVisible()
  await expect(status).toContainText('形が合っていません（LAN（RJ45） と USB-C）。つないだままにできます')
  const shapeLine = `PC の LAN — モニター の USB-C。注意: ${SHAPE_WARNING}`
  await expect(line(page, shapeLine)).toBeAttached()
  await openTab(page, '一覧')
  await expect(warnedRows(page)).toHaveCount(2)

  // 再読み込みしても、警告の印（線のラベルと、一覧の両端の実物の ⚠）がある
  await page.reload()
  await expect(line(page, shapeLine)).toBeAttached()
  await expect(diagram(page).getByText(SHAPE_WARNING)).toBeVisible()
  await openTab(page, '一覧')
  await expect(warnedRows(page)).toHaveCount(2)

  // HDMI の出力と出力を引く → 汎用の HDMI ケーブルが入る → 向きの知らせ
  await dragTo(page, freePort(pc, 'HDMI 出力'), freePort(box(page, '機器: ゲーム機'), 'HDMI 出力'))
  await expect(status).toContainText('HDMI ケーブル をはさんでつなぎました')
  await expect(status).toContainText(DIRECTION_NOTICE)
  await expect(await openListRows(page)).toHaveCount(5)

  // 出力と入力では、出ない（知らせは、つなぐたびに置き換わる）。
  // 幅 390 では、前につないだときに、引き始めた側の箱を見せるよう図が動いているので、全体を収めてから引く
  await closeSheet(page)
  await diagram(page).getByRole('button', { name: '全体を収める' }).click()
  await dragTo(page, freePort(box(page, '機器: レコーダー'), 'HDMI 出力'), freePort(monitor, 'HDMI 入力'))
  await expect(line(page, 'レコーダー の HDMI 出力 — モニター の HDMI 入力（ケーブル: HDMI ケーブル）')).toBeAttached()
  await expect(await openListRows(page)).toHaveCount(6)
  // 知らせは、ケーブルが入ったことだけ（向きの知らせは出ない）
  await expect(status.getByRole('listitem')).toHaveText(['HDMI ケーブル をはさんでつなぎました'])

  // 一覧の行と、詳細の「つながり」は、キーボードだけで使える（幅 390：「詳細」のタブ → ← で「一覧」、
  // 広い画面：一覧の上の入力 → Tab で行の名前 → Enter → 詳細の「つながり」の行 → Enter で線を選ぶ → Tab で「線を消す」→ Enter）
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await openTab(page, '詳細')
    await panelTab(page, '詳細').focus()
    await page.keyboard.press('ArrowLeft')
    await expect(panelTab(page, '一覧')).toBeFocused()
    await expect(panelTab(page, '一覧')).toHaveAttribute('aria-selected', 'true')
  } else {
    await openTab(page, '一覧')
    await addInput(page).focus()
  }
  await expect(page.getByRole('heading', { name: '実物', exact: true })).toBeVisible()
  const pcName = listRows(page).getByRole('button', { name: /^機器 PC / })
  await tabUntil(page, pcName)
  await page.keyboard.press('Enter')
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  const lan = panel(page).getByRole('button', { name: /^LANのつながりを選ぶ/ })
  await tabUntil(page, lan, { max: 40 })
  await page.keyboard.press('Enter')
  await expect(panel(page).getByRole('heading', { name: '直接の線' })).toBeFocused()
  const remove = panel(page).getByRole('button', { name: '線を消す' })
  await tabUntil(page, remove)
  await page.keyboard.press('Enter')
  await expect(line(page, shapeLine)).toHaveCount(0)
  await expect.poll(async () => (await getGraph(page, placeId)).connections.length).toBe(4)
})

test('HDMI のメスどうしを引くと、汎用の HDMI ケーブルが入る。長さを入れられ、直接つなぐに変えられる。写しの定義は 1 つだけ', async ({ page, signIn }) => {
  await signIn(page)
  const TV: DefinitionOver = { name: 'テレビ', ports: [{ label: 'HDMI 入力', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' }] }
  const ids = await Promise.all([PLAYER, MONITOR, RECORDER, TV].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const at = [
    [0, 0],
    [400, 0],
    [0, 250],
    [400, 250],
  ]
  for (const [i, [x, y]] of at.entries()) await addItem(page, placeId, { definition_id: ids[i].id, x, y })
  const status = page.getByRole('group', { name: '結線図の知らせ' }).getByRole('status')
  // 自分の定義の一覧（メニューの「定義」のモーダルの「自分の定義」）の「HDMI ケーブル（汎用）」（汎用の HDMI ケーブルの写し）の数
  // （読み込み直して数える。線を引いたときにサーバが作る写しを、一覧の取り直しに頼らずに見る）
  const copies = async () => {
    await openDiagram(page, placeId, 4)
    const list = await openDefinitions(page)
    await expect(list.getByRole('link', { name: 'ゲーム機', exact: true })).toBeVisible()
    return list.getByRole('link', { name: 'HDMI ケーブル（汎用）', exact: true }).count()
  }
  expect(await copies()).toBe(0)

  // ゲーム機の HDMI 出力（メス）からモニターの HDMI 入力（メス）へ引く → 汎用の HDMI ケーブルが入る。線のラベルに名前
  await openDiagram(page, placeId, 4)
  await dragTo(page, freePort(box(page, '機器: ゲーム機'), 'HDMI 出力'), freePort(box(page, '機器: モニター'), 'HDMI 入力'))
  const first = 'ゲーム機 の HDMI 出力 — モニター の HDMI 入力'
  await expect(line(page, `${first}（ケーブル: HDMI ケーブル）`)).toBeAttached()
  await expect(diagram(page).getByText('HDMI ケーブル', { exact: true })).toBeVisible()
  await expect(status).toContainText('HDMI ケーブル をはさんでつなぎました')
  // 「詳細」に、その線と、長さの欄。長さを入れて保存すると、ラベルに出る
  await expect(panel(page).getByRole('heading', { name: 'ケーブル HDMI ケーブル' })).toBeVisible()
  await panel(page).getByRole('textbox', { name: '長さ（cm）' }).fill('150')
  await panel(page).getByRole('button', { name: '保存する' }).click()
  await expect(diagram(page).getByText('HDMI ケーブル（150 cm）', { exact: true })).toBeVisible()
  await expect(line(page, `${first}（ケーブル: HDMI ケーブル（150 cm））`)).toBeAttached()
  // 自分の定義の一覧に、汎用の HDMI ケーブルの写しが 1 つ増えている
  expect(await copies()).toBe(1)

  // もう 1 組つなぐ（レコーダー → テレビ）→ 写しは増えない（同じ写しを使う）
  await openDiagram(page, placeId, 4)
  await dragTo(page, freePort(box(page, '機器: レコーダー'), 'HDMI 出力'), freePort(box(page, '機器: テレビ'), 'HDMI 入力'))
  const second = 'レコーダー の HDMI 出力 — テレビ の HDMI 入力'
  await expect(line(page, `${second}（ケーブル: HDMI ケーブル）`)).toBeAttached()
  const cables = (await getGraph(page, placeId)).items.filter((i) => !ids.some((d) => d.id === i.definition_id))
  expect(cables).toHaveLength(2)
  expect(cables[0].definition_id).toBe(cables[1].definition_id)
  expect(await copies()).toBe(1)

  // 1 組目（長さを入れた）を「直接つなぐに変える」→ 直接の線になり、警告。説明のとおり、長さを入れたケーブルは、箱として残る
  await openDiagram(page, placeId, 4)
  await selectLine(page, `${first}（ケーブル: HDMI ケーブル（150 cm））`)
  const bypass = panel(page).getByRole('button', { name: '直接つなぐに変える' })
  await expect(bypass).toHaveAccessibleDescription(
    '汎用のケーブルで、名前も長さも入れていないものは、一緒に消えます。ほかのケーブルは、つながっていない実物として残ります',
  )
  await bypass.click()
  await expect(line(page, `${first}。注意: オスとメスの組み合わせが合いません`)).toBeAttached()
  await expect(status).toContainText('オスとメスの組み合わせが合っていません。つないだままにできます')
  await expect(box(page, 'ケーブル: HDMI ケーブル')).toBeVisible()

  // 2 組目（名前も長さも無い）を「直接つなぐに変える」→ ケーブルの実物は消える
  await selectLine(page, `${second}（ケーブル: HDMI ケーブル）`)
  await panel(page).getByRole('button', { name: '直接つなぐに変える' }).click()
  await expect(line(page, `${second}。注意: オスとメスの組み合わせが合いません`)).toBeAttached()
  await expect(diagram(page).getByRole('group', { name: /^ケーブル: / })).toHaveCount(1)
  const graph = await getGraph(page, placeId)
  expect(graph.items).toHaveLength(5)
  expect(graph.connections).toHaveLength(2)
})

test('1 つのポートに 1 つ', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, noteDef] = await Promise.all(
    [PC, MONITOR, { ...PLAYER, name: 'ノート PC' }].map((d) => createDefinition(page, d)),
  )
  const placeId = await createPlace(page, '書斎')
  const pcItem = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitorItem = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  await addItem(page, placeId, { definition_id: noteDef.id, x: 0, y: 250 })
  expect((await connect(page, placeId, portOf(pcItem, 'HDMI 出力'), portOf(monitorItem, 'HDMI 入力'))).status).toBe(201)

  await openDiagram(page, placeId, 3)
  const pc = box(page, '機器: PC')
  const monitor = box(page, '機器: モニター')
  const note = box(page, '機器: ノート PC')

  // つながっている端子からは、引けない（引いている途中の印が付かず、つながらず、箱も動かない）
  const taken = takenPort(pc, 'HDMI 出力')
  await expect(taken).toBeAttached()
  await showDiagram(page)
  const before = await pc.boundingBox()
  const a = await center(taken)
  const b = await center(freePort(note, 'HDMI 出力'))
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await expect(diagram(page)).not.toHaveClass(/connecting/)
  await page.mouse.up()
  await expect(panel(page)).toHaveCount(0)
  expect(await pc.boundingBox()).toEqual(before)
  expect((await getGraph(page, placeId)).connections).toHaveLength(1)

  // 画面がまだ知らないうちに、相手のポートが（別のタブの代わりに API で）先につながる
  const c = await center(freePort(monitor, 'USB-C'))
  expect((await connect(page, placeId, portOf(pcItem, 'LAN'), portOf(monitorItem, 'USB-C'))).status).toBe(201)

  // 空いている（と画面が思っている）端子からは引ける（上の確かめが、引けない操作をしていたことの対照）。
  // 画面は古い内容のまま引く → すぐ送り、409 の文
  await page.mouse.move(b.x, b.y)
  await page.mouse.down()
  await page.mouse.move((b.x + c.x) / 2, (b.y + c.y) / 2, { steps: 5 })
  await expect(diagram(page)).toHaveClass(/connecting/)
  await page.mouse.move(c.x, c.y, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByRole('alert')).toHaveText(PORT_TAKEN)
  await expect(panel(page)).toHaveCount(0)
  // 取り直した図では、その端子がつながっている
  await expect(takenPort(monitor, 'USB-C')).toBeAttached()
  await expect(freePort(note, 'HDMI 出力')).toBeAttached()
  const graph = await getGraph(page, placeId)
  expect(graph.connections).toHaveLength(2)
})

test('箱を動かす', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pcItem = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitorItem = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  await openDiagram(page, placeId, 2)
  // 実物の、結線図（最初の図）の上の位置
  const itemOf = async (id: number) => positionOn(await getGraph(page, placeId), id)

  // マウスで、箱の題名をつかんで動かす → API の位置が変わる
  await dragTo(page, box(page, '機器: PC').getByText('PC', { exact: true }), { dx: 80, dy: 120 })
  await expect.poll(async () => (await itemOf(pcItem.item.id))?.y ?? 0).toBeGreaterThan(0)
  const moved = await itemOf(pcItem.item.id)
  expect(moved?.x).toBeGreaterThan(0)

  // 矢印キーで動かす（Enter で選び、↓ を 3 回）→ API の位置が変わる
  const monitor = box(page, '機器: モニター')
  await monitor.focus()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  // 3 回の後に描かれている位置を読み、API の位置が、それに等しくなるまで待つ
  // （押す間が保存の待ち時間を超えると、1 回ずつ保存される。途中の保存を拾わないように）
  const shown = await boxAt(monitor)
  expect(shown.y).toBeGreaterThan(0)
  expect(shown.x).toBe(400)
  await expect.poll(async () => (await itemOf(monitorItem.item.id))?.y).toBe(shown.y)
  const keyed = await itemOf(monitorItem.item.id)
  expect(keyed?.x).toBe(400)

  // 再読み込みしても、動かした位置にある
  await page.reload()
  await expectBoxAt(box(page, '機器: PC'), moved?.x ?? NaN, moved?.y ?? NaN)
  await expectBoxAt(box(page, '機器: モニター'), 400, keyed?.y ?? NaN)
})

test('ケーブルを替える、外す', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, shortDef] = await Promise.all(
    [PC, MONITOR, cable('HDMI ケーブル', 200), cable('HDMI ケーブル 長い', 500)].map((d) => createDefinition(page, d)),
  )
  const placeId = await createPlace(page, '居間')
  const pcItem = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitorItem = await addItem(page, placeId, { definition_id: monitorDef.id, x: 500, y: 0 })
  const hdmi = { a: portOf(pcItem, 'HDMI 出力'), b: portOf(monitorItem, 'HDMI 入力') }
  expect((await connect(page, placeId, hdmi.a, hdmi.b, { definition_id: shortDef.id, x: 250, y: 0 })).status).toBe(201)
  await openDiagram(page, placeId, 2)

  // 線を選ぶ →「ケーブルを替える」→ ラベルが変わり、元のケーブルが箱として現れる
  const ends = 'PC の HDMI 出力 — モニター の HDMI 入力'
  await selectLine(page, `${ends}（ケーブル: HDMI ケーブル（2 m））`)
  await expect(panel(page).getByRole('heading', { name: 'ケーブル HDMI ケーブル（2 m）' })).toBeVisible()
  await panel(page).getByRole('button', { name: 'ケーブルを替える' }).click()
  await panel(page).getByRole('button', { name: 'HDMI ケーブル 長い', exact: true }).click()
  await expect(line(page, `${ends}（ケーブル: HDMI ケーブル 長い（5 m））`)).toBeAttached()
  await expect(diagram(page).getByText('HDMI ケーブル 長い（5 m）', { exact: true })).toBeVisible()
  const oldCable = box(page, 'ケーブル: HDMI ケーブル')
  await expect(oldCable).toBeVisible()
  await expect(freePort(oldCable, '端 1')).toBeAttached()
  await expect(freePort(oldCable, '端 2')).toBeAttached()
  // 替えた後は、選択が消える（Task 10 の決まり）
  await expect(panel(page)).toHaveCount(0)

  // 線を選び直して「外す（ケーブルは残す）」→ 線が消え、ケーブルは両端が外れた箱として残る
  await selectLine(page, `${ends}（ケーブル: HDMI ケーブル 長い（5 m））`)
  await panel(page).getByRole('button', { name: '外す（ケーブルは残す）' }).click()
  await expect(lines(page)).toHaveCount(0)
  // 一覧では、ケーブルは箱として出ている実物の行（薄くない）
  await openTab(page, '一覧')
  await expect(listRows(page).filter({ hasText: 'HDMI ケーブル 長い（5 m）' })).not.toHaveClass(/is-off/)
  const longCable = box(page, 'ケーブル: HDMI ケーブル 長い')
  await expect(longCable).toBeVisible()
  await expect(freePort(longCable, '端 1')).toBeAttached()
  await expect(freePort(longCable, '端 2')).toBeAttached()
  await expect(freePort(box(page, '機器: PC'), 'HDMI 出力')).toBeAttached()
  let graph = await getGraph(page, placeId)
  expect(graph.connections).toHaveLength(0)
  expect(graph.items).toHaveLength(4)
  const longItem = graph.items.find((i) => i.definition_id !== pcDef.id && i.definition_id !== monitorDef.id && i.definition_id !== shortDef.id)
  if (!longItem) throw new Error('長いケーブルの実物がありません')

  // 同じケーブルを、API でつなぎ直す →「ケーブルごと消す」→ 線も箱も無い
  expect((await connect(page, placeId, hdmi.a, hdmi.b, { item_id: longItem.id })).status).toBe(201)
  await openDiagram(page, placeId, 3)
  await selectLine(page, `${ends}（ケーブル: HDMI ケーブル 長い（5 m））`)
  await panel(page).getByRole('button', { name: 'ケーブルごと消す' }).click()
  await expect(panel(page).getByText('このケーブルと、その結線 2 本が消えます')).toBeVisible()
  await panel(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(lines(page)).toHaveCount(0)
  await expect(box(page, 'ケーブル: HDMI ケーブル 長い')).toHaveCount(0)
  await openTab(page, '一覧')
  await expect(listRows(page).filter({ hasText: 'HDMI ケーブル 長い' })).toHaveCount(0)
  graph = await getGraph(page, placeId)
  expect(graph.connections).toHaveLength(0)
  expect(graph.items.map((i) => i.id)).not.toContain(longItem.id)
  expect(graph.items).toHaveLength(3)
})

test('使っているものは消せない', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pc1 = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: pcDef.id, name: '予備の PC', x: 0, y: 250 })
  const monitorItem = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  expect((await connect(page, placeId, portOf(pc1, 'HDMI 出力'), portOf(monitorItem, 'HDMI 入力'))).status).toBe(201)

  // 定義の内容（図の上のモーダル）：実物の数が出て、「定義を消す」が無い
  await openDiagram(page, placeId, 3)
  const shown = await openDefinition(page, 'PC')
  await expect(shown.getByText('この定義の実物が 2 個あります。実物を消すと、定義を消せます')).toBeVisible()
  await expect(shown.getByRole('button', { name: '定義を消す' })).toHaveCount(0)

  // 変更のモーダルで、使っているポートを消して保存 → ポートの名前入りの文。入力は残る
  await shown.getByRole('link', { name: '変更する' }).click()
  const form = dialog(page, '定義を変更')
  await expect(form).toBeVisible()
  await form.getByLabel('製品名').fill('PC 改')
  await form.getByRole('button', { name: 'ポート 1 を消す' }).click()
  await form.getByRole('button', { name: '保存する' }).click()
  const alert = form.getByRole('alert')
  await expect(alert).toContainText('結線で使っているポートは消せません（HDMI 出力）')
  await expect(alert).toContainText('結線を外してから、消してください')
  await expect(form).toBeVisible()
  await expect(form.getByLabel('製品名')).toHaveValue('PC 改')
  await expect(form.getByLabel('ポート 1 の表示名')).toHaveValue('LAN')
  await expect(form.getByLabel('ポート 2 の表示名')).toHaveCount(0)
  // サーバの定義は変わっていない
  const saved = await getDefinition(page, pcDef.id)
  expect(saved.name).toBe('PC')
  expect(saved.ports.map((p) => p.label)).toEqual(['HDMI 出力', 'LAN'])
})

test('定義を直すと、図に出る。別の場所へ移ると、その場所の図', async ({ page, signIn }) => {
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeA = await createPlace(page, '居間')
  const placeB = await createPlace(page, '書斎')
  await addItem(page, placeA, { definition_id: pcDef.id })
  await addItem(page, placeB, { definition_id: pcDef.id, name: '書斎の PC' })

  // 図を一度開いておく（画面の中の移動で戻ったときに、古い内容を出さないことを確かめる）
  await openDiagram(page, placeA, 1)
  await expect(freePort(box(page, '機器: PC'), 'HDMI 出力')).toBeAttached()

  // 図の画面の帯には、古いアプリ全体の見出し（navigation「メニュー」）は無い
  await expect(page.getByRole('navigation', { name: 'メニュー' })).toHaveCount(0)
  // メニューの「定義」のモーダルから、定義の内容を開き（その上に積むモーダル）、直す
  const shown = await openDefinition(page, 'PC')
  await shown.getByRole('link', { name: '変更する' }).click()
  const form = dialog(page, '定義を変更')
  await form.getByLabel('ポート 1 の表示名').fill('HDMI 出力（背面）')
  await form.getByRole('button', { name: '保存する' }).click()
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${pcDef.id}$`))
  await expect(dialog(page, 'PC').getByRole('cell', { name: 'HDMI 出力（背面）' })).toBeVisible()

  // 閉じると、定義のモーダルに戻る。それも閉じると、後ろの図は、もう新しい名前
  await dialog(page, 'PC').getByRole('button', { name: '閉じる' }).click()
  await expect(page).toHaveURL(/\?m=defs$/)
  await defsDialog(page).getByRole('button', { name: '閉じる' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
  await closeSheet(page)
  const pc = box(page, '機器: PC')
  await expect(pc.getByText('HDMI 出力（背面）', { exact: true })).toBeVisible()
  await expect(freePort(pc, 'HDMI 出力（背面）')).toBeAttached()
  await expect(freePort(pc, 'HDMI 出力')).toHaveCount(0)

  // 箱を選んだまま、別の場所の URL へ（読み込み直さずに）移る → その場所の図。前の場所の箱も、選択も残らない
  await pc.getByText('PC', { exact: true }).click()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await page.evaluate((path) => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, `/places/${placeB}`)
  await expect(page.getByRole('heading', { name: '書斎', level: 1 })).toBeVisible()
  await expect(box(page, '機器: 書斎の PC')).toBeVisible()
  await expect(box(page, '機器: PC')).toHaveCount(0)
  await expect(panel(page)).toHaveCount(0)
})

test('実物を消す', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, routerDef] = await Promise.all([PC, MONITOR, ROUTER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pcItem = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitorItem = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const routerItem = await addItem(page, placeId, { definition_id: routerDef.id, x: 400, y: 250 })
  expect((await connect(page, placeId, portOf(pcItem, 'HDMI 出力'), portOf(monitorItem, 'HDMI 入力'))).status).toBe(201)
  expect((await connect(page, placeId, portOf(pcItem, 'LAN'), portOf(routerItem, 'LAN 1'))).status).toBe(201)
  await openDiagram(page, placeId, 3)
  await expect(lines(page)).toHaveCount(2)

  // 箱を押して選ぶ →「実物を消す」→ 確かめの文に結線の本数 → 箱と線が消える
  await box(page, '機器: PC').getByText('PC', { exact: true }).click()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await panel(page).getByRole('button', { name: '実物を消す' }).click()
  await expect(panel(page).getByText('この実物の結線 2 本も消えます')).toBeVisible()
  await panel(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(box(page, '機器: PC')).toHaveCount(0)
  await expect(lines(page)).toHaveCount(0)
  // 一覧からも消える
  await openTab(page, '一覧')
  await expect(listRows(page)).toHaveCount(2)
  await expect(listRows(page).filter({ hasText: /^\s*PC\s*$/ })).toHaveCount(0)
  await expect(freePort(box(page, '機器: モニター'), 'HDMI 入力')).toBeAttached()
  const graph = await getGraph(page, placeId)
  expect(graph.items.map((i) => i.id)).toEqual([monitorItem.item.id, routerItem.item.id])
  expect(graph.connections).toHaveLength(0)
})

test('幅 390 のタッチで、端子を順にタップしてつなぐ', async ({ page, signIn }, testInfo) => {
  // タッチの操作は、幅 390 のタッチの端末（mobile）だけで確かめる。desktop には指が無い
  test.skip(testInfo.project.name !== 'mobile', 'タッチの端末だけ')
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 300, y: 0 })
  const noSideScroll = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await openDiagram(page, placeId, 2)
  await noSideScroll()
  await freePort(box(page, '機器: PC'), 'HDMI 出力').tap()
  await expect(diagram(page)).toHaveClass(/connecting/)
  // 端子をタップしても、箱は選ばれない（「選んだもの」のパネルが出ない）
  await expect(panel(page)).toHaveCount(0)
  await freePort(box(page, '機器: モニター'), 'HDMI 入力').tap()
  // すぐつながる（汎用の HDMI ケーブルが入る）。つないだ線は、下から引き出したパネル（「詳細」のタブ）に出る
  await expect(sidePanel(page).getByRole('region', { name: '選んだもの' }).getByRole('heading', { name: 'ケーブル HDMI ケーブル' })).toBeVisible()
  await expect(line(page, 'PC の HDMI 出力 — モニター の HDMI 入力（ケーブル: HDMI ケーブル）')).toBeAttached()
  await noSideScroll()
  await panel(page).getByRole('button', { name: '直接つなぐに変える' }).tap()
  await expect(panel(page)).toHaveCount(0)
  // 直接にしたので、HDMI のメスどうしの、オスとメスの警告が付く
  await expect(line(page, 'PC の HDMI 出力 — モニター の HDMI 入力。注意: オスとメスの組み合わせが合いません')).toBeAttached()
  // 名前も長さも入れていない汎用のケーブルは、一緒に消える（一覧は 2 台）
  await expect(await openListRows(page)).toHaveCount(2)
  await noSideScroll()
  expect((await getGraph(page, placeId)).connections).toHaveLength(1)
})

test('箱を選んだまま、端子を 1 つ押して（つなぎ始めて）Esc を押しても、選んだまま', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'マウスで押すのは広い画面だけ（タッチは、上のテスト）')
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 300, y: 0 })
  await openDiagram(page, placeId, 2)
  await box(page, '機器: PC').getByText('PC', { exact: true }).click()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await freePort(box(page, '機器: モニター'), 'HDMI 入力').click()
  await expect(diagram(page)).toHaveClass(/connecting/)
  await page.keyboard.press('Escape')
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
})

// 線の端を掴む所の印（選んでいる線の両端。CableEdge の GrabMark）
const grabMarks = (l: Locator) => l.locator('.line-grab')

test('線を選び、端を掴んで、別の空いている端子へ引くと、挿し直す。線は選ばれたまま。読み込み直しても同じ', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '掴む所はマウスで引く（タッチの端末では、詳細の「挿し直す」を使う。下のテスト）')
  await signIn(page)
  const [pcDef, monitorDef, playerDef] = await Promise.all([PC, MONITOR, PLAYER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  await addItem(page, placeId, { definition_id: playerDef.id, x: 0, y: 250 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  await openDiagram(page, placeId, 3)
  const before = 'PC の HDMI 出力 — モニター の HDMI 入力。注意: オスとメスの組み合わせが合いません'
  // 選んでいない線には、掴む所が無い
  await expect(grabMarks(line(page, before))).toHaveCount(0)
  await selectLine(page, before)
  await expect(grabMarks(line(page, before))).toHaveCount(2)

  // PC の側（from。印の 1 つ目）を掴んで、ゲーム機の HDMI 出力へ
  const status = page.getByRole('group', { name: '結線図の知らせ' }).getByRole('status')
  await dragTo(page, grabMarks(line(page, before)).first(), freePort(box(page, '機器: ゲーム機'), 'HDMI 出力'))
  const after = /^(ゲーム機 の HDMI 出力 — モニター の HDMI 入力|モニター の HDMI 入力 — ゲーム機 の HDMI 出力)。注意: /
  const now = diagram(page).locator('.react-flow__edge.selected')
  await expect(now).toHaveAccessibleName(after)
  await expect(status).toContainText('挿し直しました')
  await expect(panel(page).getByRole('heading', { name: '直接の線' })).toBeVisible()
  await expect(panel(page).getByRole('list', { name: '両端' })).toContainText('ゲーム機 の HDMI 出力')
  await expect(freePort(box(page, '機器: PC'), 'HDMI 出力')).toBeAttached()
  await expect(lines(page)).toHaveCount(1)

  // 端子の無い所で放しても、元の端子に戻して放しても、何も変わらない（送らない。結線の id も同じ）
  const idBefore = (await getGraph(page, placeId)).connections[0].id
  await dragTo(page, grabMarks(now).first(), { dx: 0, dy: 120 })
  // 印の 2 つ目は、線の to の側の端（名前の「 — 」の後ろ）
  const toEnd = (await now.getAttribute('aria-label'))?.startsWith('ゲーム機')
    ? takenPort(box(page, '機器: モニター'), 'HDMI 入力')
    : takenPort(box(page, '機器: ゲーム機'), 'HDMI 出力')
  await dragTo(page, grabMarks(now).last(), toEnd)
  await expect(lines(page)).toHaveCount(1)
  await expect(now).toHaveAccessibleName(after)
  expect((await getGraph(page, placeId)).connections.map((c) => c.id)).toEqual([idBefore])

  // 選んでいる線の端の端子を押しても、箱は選ばれず、線を選んだまま（掴む所も残る）。端子の、箱の内側の半分を押す
  const toBox = await toEnd.boundingBox()
  if (!toBox) throw new Error('端子が見えません')
  const inward = (await now.getAttribute('aria-label'))?.startsWith('ゲーム機') ? 2 : -2
  await page.mouse.click(toBox.x + toBox.width / 2 + inward, toBox.y + toBox.height / 2)
  await expect(panel(page).getByRole('heading', { name: '直接の線' })).toBeVisible()
  await expect(now).toHaveAccessibleName(after)
  await expect(grabMarks(now)).toHaveCount(2)

  await page.reload()
  await expect(lines(page)).toHaveCount(1)
  await expect(lines(page).first()).toHaveAccessibleName(after)
  const graph = await getGraph(page, placeId)
  expect(graph.connections).toHaveLength(1)
  const ends = [graph.connections[0].a.item_id, graph.connections[0].b.item_id].sort()
  expect(ends).toEqual([monitor.item.id, graph.items.find((i) => i.definition_id === playerDef.id)!.id].sort())
})

test('指だけの端末（タッチ）では、選んでいる線に掴む所を出さない（詳細の「挿し直す」を使う）', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'hasTouch の端末だけ')
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  await openDiagram(page, placeId, 2)
  const name = 'PC の HDMI 出力 — モニター の HDMI 入力。注意: オスとメスの組み合わせが合いません'
  await selectLine(page, name)
  await expect(line(page, name)).toHaveClass(/selected/)
  await expect(panel(page).getByRole('button', { name: '（モニター — HDMI 入力）の側を挿し直す' })).toBeVisible()
  await expect(grabMarks(line(page, name))).toHaveCount(0)
  await expect(line(page, name).locator('.react-flow__edgeupdater')).toHaveCount(0)
})

test('線の詳細の「挿し直す」から、別の空いている端子へ挿し直す（キーボードでも）', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, playerDef] = await Promise.all([PC, MONITOR, PLAYER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  await addItem(page, placeId, { definition_id: playerDef.id, x: 0, y: 250 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  await openDiagram(page, placeId, 3)
  await selectLine(page, 'PC の HDMI 出力 — モニター の HDMI 入力。注意: オスとメスの組み合わせが合いません')
  const opener = panel(page).getByRole('button', { name: '（モニター — HDMI 入力）の側を挿し直す' })
  await opener.click()
  const select = panel(page).getByRole('combobox', { name: '挿し直す先' })
  await expect(select).toBeFocused()
  // 直接の線なので、残る側（PC）の端子は、選べない
  await expect(select.getByRole('option')).toHaveText(['選んでください', 'モニター — USB-C', 'ゲーム機 — HDMI 出力'])
  await select.selectOption({ label: 'モニター — USB-C' })
  await panel(page).getByRole('button', { name: '挿し直す', exact: true }).focus()
  await page.keyboard.press('Enter')
  const after = 'PC の HDMI 出力 — モニター の USB-C。注意: 端子の形が合いません'
  await expect(line(page, after)).toBeAttached()
  await expect(line(page, after)).toHaveClass(/selected/)
  await expect(panel(page).getByRole('heading', { name: '直接の線' })).toBeFocused()
  await expect(page.getByRole('group', { name: '結線図の知らせ' }).getByRole('status')).toContainText('挿し直しました')
  await page.reload()
  await expect(line(page, after)).toBeAttached()
})

test('つないだ線の内容が出ても、図を押し下げない（広い画面では、枠も箱も動かない）', async ({ page, signIn }, testInfo) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  await openDiagram(page, placeId, 2)
  const pc = box(page, '機器: PC')
  const monitor = box(page, '機器: モニター')
  // 図の枠と、箱の画面の上の位置と大きさ（止まってから測る）
  await center(monitor)
  const frameBefore = await diagram(page).boundingBox()
  const boxBefore = await monitor.boundingBox()
  if (!frameBefore) throw new Error('図の枠がありません')
  // ページは、縦にも横にもスクロールしない
  const noScroll = () =>
    page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight && document.documentElement.scrollWidth <= window.innerWidth,
    )
  expect(await noScroll()).toBe(true)

  await dragTo(page, freePort(pc, 'HDMI 出力'), freePort(monitor, 'HDMI 入力'))
  await expect(panel(page)).toBeVisible()
  expect(await noScroll()).toBe(true)
  if (testInfo.project.name === 'desktop') {
    expect(await diagram(page).boundingBox()).toEqual(frameBefore)
    expect(await monitor.boundingBox()).toEqual(boxBefore)
  } else {
    // 幅 390：パネルを引き出すと、図の枠は、上の帯とパネルの間に縮む（上の端と幅は、そのまま）。
    // 線を引き始めた側の箱は、縮んだ枠の中に見えていて、押せる
    await expect.poll(async () => (await diagram(page).boundingBox())?.height).toBeLessThan(frameBefore.height)
    const shrunk = await diagram(page).boundingBox()
    expect(shrunk?.y).toBe(frameBefore.y)
    expect(shrunk?.width).toBe(frameBefore.width)
    const panelBox = await sidePanel(page).boundingBox()
    expect((shrunk?.y ?? 0) + (shrunk?.height ?? 0)).toBeLessThanOrEqual((panelBox?.y ?? 0) + 1)
    await center(pc)
    expect(await pressable(diagram(page), pc)).toBe(true)
  }
  // Esc で選ぶのをやめると、詳細は空に戻る（案内は読み上げだけ。図は押し下げない）。詳細に「選ぶのをやめる」のボタンは無い
  await expect(panel(page).getByRole('button', { name: '選ぶのをやめる' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(detailPane(page)).toHaveText('図の中の箱か線を選んでください')
  await expect(detailPane(page).getByText('図の中の箱か線を選んでください')).toHaveClass(/visually-hidden/)
  if (testInfo.project.name === 'desktop') {
    expect(await diagram(page).boundingBox()).toEqual(frameBefore)
    expect(await monitor.boundingBox()).toEqual(boxBefore)
  }
})

test('幅 390：パネルを引き出しても、選んだ箱と、置いた箱が見えて、押せる', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '下から引き出す形だけ')
  await signIn(page)
  const ids = await Promise.all([PC, MONITOR, ROUTER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  // 縦に並べる（選んだ下の箱が、引き出したパネルの位置に来るように）
  await addItem(page, placeId, { definition_id: ids[0].id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: ids[1].id, x: 0, y: 700 })
  await openDiagram(page, placeId, 2)
  const monitor = box(page, '機器: モニター')
  await expectSheetClosed(page)

  // 下の箱をタップして選ぶ → パネルが開く → 選んだ箱は、縮んだ枠の中に見えていて、押せる
  await monitor.getByText('モニター', { exact: true }).tap()
  await expect(panel(page).getByRole('heading', { name: '機器 モニター' })).toBeVisible()
  await center(monitor)
  expect(await pressable(diagram(page), monitor)).toBe(true)

  // パネルを開いたまま、一覧の上の入力から置く → 置いた箱は、枠の中に見えていて、押せる
  await addFromBox(page, 'ルーター')
  const router = box(page, '機器: ルーター')
  await expect(router).toBeVisible()
  await expect.poll(() => insideFrame(page, router), 'ルーターが、縮んだ枠の中にある').toBe(true)
  await center(router)
  expect(await pressable(diagram(page), router)).toBe(true)
})

test('箱を引いて動かすだけでは、パネルを開かない。同じ箱を押し直すと、詳細に出る（幅 390 では「詳細」に切り替わって開く）', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  await openDiagram(page, placeId, 2)
  const pc = box(page, '機器: PC')
  const title = pc.getByText('PC', { exact: true })
  const narrow = (page.viewportSize()?.width ?? 0) < 768

  // 引いて動かす → パネルは開かず、タブも変わらない。押すと、選ばれて、詳細に出る（幅 390 では「詳細」に切り替わって開く）
  await expectDragKeepsPanel(page, diagram(page), title, {
    moved: async () => {
      await expect.poll(async () => (await boxAt(pc)).y).toBeGreaterThan(0)
    },
    empty: '図の中の箱か線を選んでください',
    heading: '機器 PC',
  })
  // 選んだまま、一覧の上の入力へ移る（幅 390 では、たたむ）→ 同じ箱を押し直す → また詳細に出る（幅 390 では開く。広い画面では一覧も出たまま）
  if (narrow) await closeSheet(page)
  else await addInput(page).focus()
  await title.click()
  await expectDetailShown(page)
  if (!narrow) await expect(listPane(page)).toBeVisible()
  await expect(detailPane(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
})

test('横に 3 台：左の出力と右の入力の線は、真ん中の箱の上か下を回る', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '書斎')
  const leftPc = await addItem(page, placeId, { definition_id: pcDef.id, name: '左の PC', x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: pcDef.id, name: '真ん中の PC', x: 400, y: 0 })
  const monitorItem = await addItem(page, placeId, { definition_id: monitorDef.id, x: 800, y: 0 })
  expect((await connect(page, placeId, portOf(leftPc, 'HDMI 出力'), portOf(monitorItem, 'HDMI 入力'))).status).toBe(201)
  await openDiagram(page, placeId, 3)
  await expect(lines(page)).toHaveCount(1)
  await showDiagram(page)

  // 線の path の外接の長方形が、真ん中の箱の上端より上か、下端より下まで伸びている（画面の座標で比べる）
  const middle = box(page, '機器: 真ん中の PC')
  const path = lines(page).locator('path').first()
  await center(middle)
  await expect
    .poll(async () => {
      const p = await path.boundingBox()
      const m = await middle.boundingBox()
      if (!p || !m) return false
      return p.y < m.y || p.y + p.height > m.y + m.height
    }, '線が、真ん中の箱を回る')
    .toBe(true)
})

test('最初の読み込みに、図のライブラリが入らない', async ({ page, signIn }, testInfo) => {
  // 読み込むファイルの分かれ方は幅によらないので、desktop だけで確かめる
  test.skip(testInfo.project.name !== 'desktop', '幅によらない')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)

  // 読み込まれた JavaScript の URL を集める。e2e は、ビルドした dist を Apache で出す構成（compose.yaml の dist）
  const scripts: string[] = []
  page.on('response', (res) => {
    if (res.request().resourceType() === 'script') scripts.push(res.url())
  })
  // 図の分のファイルか：中身に React Flow の印（クラス名の接頭辞）があるか
  const hasFlow = async (urls: string[]) => {
    const found: string[] = []
    for (const url of urls) if ((await (await page.request.get(url)).text()).includes('react-flow__')) found.push(url)
    return found
  }

  // 図の画面でないページ（「ページが見つかりません」）から始める
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible()
  const first = [...scripts]
  expect(first.length).toBeGreaterThan(0)
  expect(await hasFlow(first)).toEqual([])

  // 場所を作り、画面の中の移動（読み込み直さない）で結線図へ → 図の分が、後から読み込まれる
  const placeId = await createPlace(page, '居間')
  await addItem(page, placeId, { definition_id: pcDef.id })
  await page.evaluate((path) => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, `/places/${placeId}`)
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
  await expect(box(page, '機器: PC')).toBeVisible()
  const later = scripts.filter((u) => !first.includes(u))
  expect(later.length).toBeGreaterThan(0)
  expect((await hasFlow(later)).length).toBeGreaterThan(0)
})

test('線を選び、ハンドルを → で動かす・マウスで引っ張ると、線が動く。読み込み直しても同じ。「線の位置を戻す」で 0', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'ハンドルは、マウスなどがあるときだけ（掴む所と同じ）')
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 200 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  await openDiagram(page, placeId, 2)
  const name = 'PC の HDMI 出力 — モニター の HDMI 入力。注意: オスとメスの組み合わせが合いません'
  const handle = diagram(page).getByRole('slider', { name: '線の位置' })
  // 選んでいない線には、ハンドルが無い
  await expect(handle).toHaveCount(0)
  await selectLine(page, name)
  await expect(handle).toHaveAttribute('aria-valuenow', '0')
  const path = line(page, name).locator('.react-flow__edge-path')
  const before = await path.getAttribute('d')

  await handle.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', '16')
  await expect(path).not.toHaveAttribute('d', before ?? '')
  const shifts = async () => (await getGraph(page, placeId)).diagram_lines.map((r) => r.dx)
  await expect.poll(shifts).toEqual([16])

  // マウスで右へ引っ張る（図の倍率で割った分だけ動く）
  const r = await handle.boundingBox()
  if (!r) throw new Error('ハンドルが見えません')
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width / 2 + 30, r.y + r.height / 2, { steps: 5 })
  await page.mouse.up()
  const dragged = Number(await handle.getAttribute('aria-valuenow'))
  expect(dragged).toBeGreaterThan(16)
  await expect.poll(shifts).toEqual([dragged])
  // 引っ張っても、線は選んだまま
  await expect(panel(page).getByRole('heading', { name: '直接の線' })).toBeVisible()

  await page.reload()
  await waitFitted(diagram(page))
  await selectLine(page, name)
  await expect(handle).toHaveAttribute('aria-valuenow', String(dragged))

  await panel(page).getByRole('button', { name: '線の位置を戻す' }).click()
  await expect(handle).toHaveAttribute('aria-valuenow', '0')
  await expect.poll(shifts).toEqual([])
  await expect(panel(page).getByRole('button', { name: '線の位置を戻す' })).toHaveCount(0)
})
