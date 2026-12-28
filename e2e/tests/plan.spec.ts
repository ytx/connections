import type { Locator, Page } from '@playwright/test'
import {
  test,
  expect,
  HEADERS,
  addItem,
  connect,
  createDefinition,
  createFurniture,
  createPlace,
  createRoom,
  deleteRoom,
  getGraph,
  placeItem,
  portOf,
  type DefinitionOver,
} from './fixtures'
import {
  bar,
  barMenu,
  box,
  boxAt,
  boxes,
  centerIn,
  addCandidate,
  addFromBox,
  addInput,
  closeSheet,
  detailPane,
  diagram,
  dragIn,
  expectBoxAt,
  expectDragKeepsPanel,
  freePort,
  line,
  manageDialog,
  listPane,
  manageRow,
  openManage,
  openTab,
  pressable,
  showFrame,
  sidePanel,
  viewLink,
  waitFitted,
} from './flow'

// ---- 準備に使う定義（API で登録する）。大きさは cm ----

const PC: DefinitionOver = {
  name: 'PC',
  width_cm: 45,
  depth_cm: 20,
  ports: [
    { label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' },
    { label: 'LAN', shape: 'rj45', gender: 'female', standard: '' },
  ],
}
const MONITOR: DefinitionOver = {
  name: 'モニター',
  width_cm: 60,
  depth_cm: 20,
  ports: [{ label: 'HDMI 入力', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' }],
}
const HDMI_CABLE: DefinitionOver = {
  kind: 'cable',
  name: 'HDMI ケーブル',
  cable_length_cm: 200,
  ports: [
    { label: '端 1', shape: 'hdmi', gender: 'male', standard: '' },
    { label: '端 2', shape: 'hdmi', gender: 'male', standard: '' },
  ],
}

// 画面の文（web/src/places/plan/lengths.ts、web/src/places/outcome.ts の定数と同じ）
const SHORT_TEXT = '足りないかもしれません'
const ROOM_GONE_TEXT = '部屋が見つかりません。ほかの画面で消された可能性があります'

// ---- 配置図の中を探す（役割と名前で。React Flow の内部のクラス名には頼らない） ----

const plan = (page: Page) => page.getByRole('region', { name: '配置図', exact: true })
// 箱（node）。名前は「家具: 机」「実物: PC」の形
const planBox = (page: Page, name: string) => plan(page).getByRole('group', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: '選んだもの' })
// 上の帯（navigation「場所」）の「結線図」「配置図」のリンクと、部屋のメニュー（ボタンには、いまの部屋の名前）
const roomButton = (page: Page) => barMenu(page, '部屋を選ぶ')
const roomList = (page: Page) => bar(page).getByRole('list', { name: '部屋を選ぶ' })
// 部屋のメニューを開いて、部屋のリンクを押す
async function chooseRoom(page: Page, name: string) {
  await roomButton(page).click()
  await roomList(page).getByRole('link', { name, exact: true }).click()
  await expect(roomList(page)).toHaveCount(0)
}
// 下から引き出したパネルが開いている（たたむボタンがある）
const sidePanelOpen = (page: Page) => page.getByRole('complementary', { name: 'パネル' }).getByRole('button', { name: 'パネルをたたむ' })
// 図の枠の知らせ（部屋が消されて移ってきた理由、位置を保存できなかった、など。1 つの領域の中に、文が並ぶ）
const planNotice = (page: Page) => page.getByRole('group', { name: '配置図の知らせ' }).getByRole('alert')
// 左のパネルの「一覧」（場所の実物の全部。結線図と同じ部品。開いてから使う）と、その 1 行（名前で探す）
const itemList = (page: Page) => page.getByRole('region', { name: '実物', exact: true })
const listRow = (page: Page, title: string) => itemList(page).getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) })
// 「一覧」の、実物の表の下の「家具を足す」の節を開いて返す（はじめは閉じている。開いていれば、そのまま）
async function openFurniture(page: Page): Promise<Locator> {
  await openTab(page, '一覧')
  const section = listPane(page).getByRole('region', { name: '家具を足す', exact: true })
  const toggle = section.getByRole('button', { name: '家具を足す', exact: true })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  return section
}
// 家具のフォームの送るボタン（節の見出しのボタン「家具を足す」とは、名前を分けてある）
const furnitureSubmit = (section: Locator) => section.locator('form').getByRole('button', { name: '足す', exact: true })

// 図の倍率（PX_PER_CM）。実物の箱の左上（図の座標）は、中心（cm）から箱の半分を引いた所
const px = (cm: number) => cm * 2
const itemBoxAt = (x_cm: number, y_cm: number, w_cm: number, d_cm: number) => ({ x: px(x_cm) - px(w_cm) / 2, y: px(y_cm) - px(d_cm) / 2 })
const boxSize = (b: Locator) => b.evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight])

// 応答を待つ（操作の前に仕掛ける）
const responseOf = (page: Page, method: string, path: string) =>
  page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname === path)

// 部屋の配置図を開き、実物の箱が count 個描かれ、最初の収めが済むまで待つ
async function openPlan(page: Page, placeId: number, roomId: number, count: number) {
  await page.goto(`/places/${placeId}/plan/${roomId}`)
  await expect(plan(page)).toBeVisible()
  await expect(plan(page).getByRole('group', { name: /^実物: / })).toHaveCount(count)
  await waitFitted(plan(page))
}

// 実物の箱を押して選ぶ（左のパネルの「詳細」に、選んだものが出る）。
// 幅 768 未満では、引き出したパネルで図の枠が縮んでいることがあるので、先に閉じる
async function selectItem(page: Page, title: string) {
  await closeSheet(page)
  await showFrame(plan(page))
  const b = planBox(page, `実物: ${title}`)
  await centerIn(plan(page), b)
  await b.click()
  await expect(panel(page).getByRole('heading', { name: `機器 ${title}` })).toBeVisible()
}

// 家具の箱を押して選ぶ（selectItem と同じ。見出しは「家具 名前」（家具の印と名前））
async function selectFurniture(page: Page, name: string) {
  await closeSheet(page)
  await showFrame(plan(page))
  const b = planBox(page, `家具: ${name}`)
  await centerIn(plan(page), b)
  await b.click()
  await expect(panel(page).getByRole('heading', { name: `家具 ${name}` })).toBeVisible()
}

// 選んだ家具の「90 度回す」を押し、位置の保存（PUT /rooms/{id}/layout、1 回）の応答を待つ。送った本文を返す
async function rotateSelectedFurniture(page: Page, roomId: number) {
  const saved = responseOf(page, 'PUT', `/api/rooms/${roomId}/layout`)
  await panel(page).getByRole('button', { name: '90 度回す' }).click()
  const res = await saved
  expect(res.status()).toBe(200)
  return res.request().postDataJSON() as {
    furniture: { id: number; x_cm: number; y_cm: number; width_cm?: number; depth_cm?: number }[]
    items: { id: number; x_cm: number; y_cm: number; rotation?: number }[]
  }
}

// 図の家具の箱が、左上 (x_cm, y_cm)、大きさ w_cm × d_cm に描かれている
async function expectFurnitureBox(page: Page, name: string, x_cm: number, y_cm: number, w_cm: number, d_cm: number) {
  const b = planBox(page, `家具: ${name}`)
  await expectBoxAt(b, px(x_cm), px(y_cm))
  await expect.poll(() => boxSize(b)).toEqual([px(w_cm), px(d_cm)])
}

// 図の実物の箱が、中心 (x_cm, y_cm)、大きさ w_cm × d_cm（向きを入れた後の大きさ）に描かれている
async function expectItemBox(page: Page, title: string, x_cm: number, y_cm: number, w_cm: number, d_cm: number) {
  const b = planBox(page, `実物: ${title}`)
  const at = itemBoxAt(x_cm, y_cm, w_cm, d_cm)
  await expectBoxAt(b, at.x, at.y)
  await expect.poll(() => boxSize(b)).toEqual([px(w_cm), px(d_cm)])
}

test('部屋を作り、家具を足し、機器を置く。読み込み直しても、同じ位置', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))

  // 場所を作る（画面から）→ 結線図 → 「配置図」へ
  await page.goto('/places')
  await page.getByRole('textbox', { name: '場所の名前' }).fill('自宅')
  await page.getByRole('button', { name: '場所を作る' }).click()
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
  const placeId = Number(/\/places\/(\d+)\//.exec(page.url())?.[1])
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 300 })
  // 帯の「配置図」を押すと、配置図の入口へ移る。部屋が無いので、図の枠に「まだありません」と「部屋を作る」。左のパネルは無い。
  // 帯の部屋のメニューは「部屋を選ぶ」（項目は「部屋を管理…」だけ）
  await viewLink(page, '配置図').click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan$`))
  await expect(page.getByText('まだありません')).toBeVisible()
  await expect(sidePanel(page)).toHaveCount(0)
  await expect(viewLink(page, '配置図')).toHaveAttribute('aria-current', 'page')
  await expect(roomButton(page)).toHaveText(/部屋を選ぶ/)

  // 部屋を作る（図の所の「部屋を作る」で、管理のモーダル。400 × 300）→ その部屋の配置図へ移って閉じる
  await page.getByRole('button', { name: '部屋を作る' }).click()
  const creating = manageDialog(page, 'plan')
  await expect(creating).toBeVisible()
  await creating.getByRole('textbox', { name: '部屋の名前' }).fill('書斎')
  await creating.getByRole('textbox', { name: '幅（cm）' }).fill('400')
  await creating.getByRole('textbox', { name: '奥行き（cm）' }).fill('300')
  await creating.getByRole('button', { name: '部屋を作る' }).click()
  await expect(creating).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/\\d+$`))
  const roomId = Number(/\/plan\/(\d+)$/.exec(page.url())?.[1])
  // 何も選んでいないとき、詳細は空（部屋の名前と大きさを出さない。狭い画面では、パネルが閉じた形で始まるので、開いて見る）。
  // 部屋の名前は帯のメニュー、大きさは管理のモーダルの行
  await openTab(page, '詳細')
  await expect(detailPane(page)).toHaveText('図の中の家具か実物を選んでください')
  await expect(detailPane(page).getByRole('heading')).toHaveCount(0)
  await expect(roomButton(page)).toHaveText(/書斎/)
  const sized = await openManage(page, 'plan')
  await expect(manageRow(sized, '書斎')).toContainText('400 × 300 cm')
  await sized.getByRole('button', { name: '閉じる' }).click()
  await expect(sized).toHaveCount(0)
  await expect(plan(page)).toBeVisible()

  // 家具を足す（「一覧」の表の下の「家具を足す」の節。はじめは閉じている。部屋の真ん中に置かれ、選ばれて「詳細」に出る）
  await openTab(page, '一覧')
  await expect(listPane(page).getByRole('region', { name: '家具を足す', exact: true }).getByRole('button', { name: '家具を足す', exact: true }).first()).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  const form = await openFurniture(page)
  await form.getByLabel('家具の名前').fill('机')
  await form.getByLabel('幅（cm）').fill('160')
  await form.getByLabel('奥行き（cm）').fill('70')
  const added = responseOf(page, 'POST', `/api/rooms/${roomId}/furniture`)
  await furnitureSubmit(form).click()
  expect((await added).status()).toBe(201)
  await expect(planBox(page, '家具: 机')).toBeVisible()
  await expect(panel(page).getByRole('heading', { name: '家具 机' })).toBeVisible()

  // 機器を 2 台置く（「一覧」の、置いていない行の「この部屋に置く」。部屋の真ん中。机の上になる）。選んでいるもの（机）は変えない
  await openTab(page, '一覧')
  for (const [title, added] of [
    ['PC', pc],
    ['モニター', monitor],
  ] as const) {
    await expect(listRow(page, title)).toContainText('置いていません')
    const placed = responseOf(page, 'PUT', `/api/items/${added.item.id}/placement`)
    await listRow(page, title).getByRole('button', { name: `${title}をこの部屋に置く`, exact: true }).click()
    expect((await placed).status()).toBe(200)
    await expect(planBox(page, `実物: ${title}`)).toBeVisible()
    await expect(listRow(page, title)).not.toHaveClass(/is-off/)
  }
  await expect(planBox(page, '家具: 机')).toHaveClass(/\bselected\b/)
  await expect(itemList(page).getByRole('button', { name: /をこの部屋に置く$/ })).toHaveCount(0)

  // サーバの内容：机は (120, 115)、実物は中心 (200, 150)
  const graph = await getGraph(page, placeId)
  expect(graph.furniture.map(({ name, x_cm, y_cm, width_cm, depth_cm }) => ({ name, x_cm, y_cm, width_cm, depth_cm }))).toEqual([
    { name: '机', x_cm: 120, y_cm: 115, width_cm: 160, depth_cm: 70 },
  ])
  expect(graph.items.map(({ room_id, plan_x_cm, plan_y_cm, rotation }) => ({ room_id, plan_x_cm, plan_y_cm, rotation }))).toEqual([
    { room_id: roomId, plan_x_cm: 200, plan_y_cm: 150, rotation: 0 },
    { room_id: roomId, plan_x_cm: 200, plan_y_cm: 150, rotation: 0 },
  ])

  // 読み込み直す前と後で、図の位置がサーバの内容のとおり。一覧にも出る
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    await expectBoxAt(planBox(page, '家具: 机'), px(120), px(115))
    const pcAt = itemBoxAt(200, 150, 45, 20)
    await expectBoxAt(planBox(page, '実物: PC'), pcAt.x, pcAt.y)
    const monitorAt = itemBoxAt(200, 150, 60, 20)
    await expectBoxAt(planBox(page, '実物: モニター'), monitorAt.x, monitorAt.y)
    await openTab(page, '一覧')
    await expect(itemList(page).getByRole('listitem')).toHaveCount(2)
    // 行の名前がボタン（押すと選ぶ）。位置の文は、一覧には出さず、選んだときに詳細の名前のすぐ下に出す
    for (const title of ['PC', 'モニター']) {
      await expect(listRow(page, title).getByRole('button')).toHaveAccessibleName(`機器 ${title}`)
      await expect(listRow(page, title)).not.toContainText('左から')
      await listRow(page, title).getByRole('button').click()
      const chosen = page.getByRole('region', { name: '選んだもの' })
      await expect(chosen.getByRole('heading', { name: `機器 ${title}` })).toBeVisible()
      await expect(chosen.locator('.selection-note')).toHaveText('左から 200 cm、奥から 150 cm、0 度、高さの指定なし、机の上')
      await openTab(page, '一覧')
    }
  }
})

test('配置図の一覧の上の入力で、定義から実物を作って部屋の真ん中に置く。結線図には載らず、結線図の「一覧」の行から載せる', async ({ page, signIn }) => {
  await signIn(page)
  await Promise.all([PC, HDMI_CABLE].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await page.goto(`/places/${placeId}/plan/${roomId}`)
  await expect(plan(page)).toBeVisible()

  // ケーブルの定義の候補は、選べず（aria-disabled）、理由の文。押しても作らない
  await openTab(page, '一覧')
  await addInput(page).fill('HDMI ケーブル')
  const cableOption = addCandidate(page, 'HDMI ケーブル', '自分の定義')
  await expect(cableOption).toContainText('ケーブルは、部屋には置けません')
  await expect(cableOption).toHaveAttribute('aria-disabled', 'true')
  await cableOption.click({ force: true })
  await expect(planBox(page, '実物: HDMI ケーブル')).toHaveCount(0)
  expect((await getGraph(page, placeId)).items).toEqual([])
  await addInput(page).fill('')

  // PC を置く → 部屋の真ん中。足した実物は選ばない（設計書 5.17。入力に焦点が残り、続けて足せる）
  const created = responseOf(page, 'POST', `/api/places/${placeId}/items`)
  await addFromBox(page, 'PC')
  expect((await created).status()).toBe(201)
  await expect(planBox(page, '実物: PC')).toBeVisible()
  await expect(planBox(page, '実物: PC')).not.toHaveClass(/\bselected\b/)
  await expect(panel(page)).toHaveCount(0)
  await expect(addInput(page)).toBeFocused()
  const pcAt = itemBoxAt(200, 150, 45, 20)
  await expectBoxAt(planBox(page, '実物: PC'), pcAt.x, pcAt.y)

  // サーバの内容：部屋の真ん中 (200, 150)、向き 0。どの結線図にも載っていない
  const graph = await getGraph(page, placeId)
  expect(graph.items.map(({ room_id, plan_x_cm, plan_y_cm, rotation, height_cm }) => ({ room_id, plan_x_cm, plan_y_cm, rotation, height_cm }))).toEqual([
    { room_id: roomId, plan_x_cm: 200, plan_y_cm: 150, rotation: 0, height_cm: null },
  ])
  expect(graph.diagram_items).toEqual([])

  // 同じ定義から、もう 1 台置く → 名前は同じ（定義の題名）。一覧の行で選び、「詳細」の名前の欄で変えると、札の名前が変わる
  await addFromBox(page, 'PC')
  await expect(plan(page).getByRole('group', { name: '実物: PC', exact: true })).toHaveCount(2)
  await expect(itemList(page).getByRole('listitem')).toHaveCount(2)
  await itemList(page).getByRole('button', { name: /^機器 PC/ }).last().click()
  const chosen = panel(page)
  await expect(chosen.getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await chosen.getByRole('textbox', { name: '名前' }).fill('予備の PC')
  await chosen.getByRole('button', { name: '保存する', exact: true }).click()
  await expect(chosen.getByText('保存しました')).toBeVisible()
  await expect(planBox(page, '実物: 予備の PC')).toBeVisible()
  await expect(planBox(page, '実物: PC')).toHaveCount(1)
  await expect.poll(async () => (await getGraph(page, placeId)).items.map((i) => i.name).sort()).toEqual(['予備の PC', null].sort())

  // 結線図へ → 箱は無い。「一覧」に、この図に無い 2 台（名前を変えた 1 台は、その名前）。行から載せると、箱が出る
  await viewLink(page, '結線図').click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/\\d+$`))
  await expect(boxes(page)).toHaveCount(0)
  await openTab(page, '一覧')
  const list = sidePanel(page).getByRole('region', { name: '実物', exact: true })
  await expect(list.locator('li.is-off')).toHaveCount(2)
  await list.getByRole('button', { name: '予備の PCをこの図に載せる', exact: true }).click()
  await expect(box(page, '機器: 予備の PC')).toBeAttached()
  await expect(list.locator('li.is-off')).toHaveCount(1)
  await list.getByRole('button', { name: 'PCをこの図に載せる', exact: true }).click()
  await expect(list.locator('li.is-off')).toHaveCount(0)
  await expect(box(page, '機器: PC')).toBeAttached()
  expect((await getGraph(page, placeId)).diagram_items).toHaveLength(2)
})

test('家具を動かすと、上の実物も動き、床の実物は動かない', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  const deskId = await createFurniture(page, roomId, { name: '机', x_cm: 40, y_cm: 30, width_cm: 160, depth_cm: 70 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 300 })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 80, y_cm: 60 }) // 机の上
  await placeItem(page, monitor.item.id, { room_id: roomId, x_cm: 300, y_cm: 250 }) // 床
  await openPlan(page, placeId, roomId, 2)

  // 机を、右下へドラッグする。位置の保存（1 回の PUT）を待つ
  const saved = responseOf(page, 'PUT', `/api/rooms/${roomId}/layout`)
  await dragIn(page, plan(page), planBox(page, '家具: 机'), { dx: 60, dy: 40 })
  const res = await saved
  expect(res.status()).toBe(200)
  // 送った内容：机と、その上の PC だけ（床のモニターは入らない）
  const body = res.request().postDataJSON() as { furniture: { id: number }[]; items: { id: number }[] }
  expect(body.furniture.map((f) => f.id)).toEqual([deskId])
  expect(body.items.map((i) => i.id)).toEqual([pc.item.id])

  // サーバの内容：机が動いた分だけ、PC も動いた。モニターはそのまま
  const graph = await getGraph(page, placeId)
  const desk = graph.furniture.find((f) => f.id === deskId)!
  const dx = desk.x_cm - 40
  const dy = desk.y_cm - 30
  expect(dx).toBeGreaterThan(0)
  expect(dy).toBeGreaterThan(0)
  const at = (id: number) => {
    const i = graph.items.find((x) => x.id === id)!
    return { x: i.plan_x_cm, y: i.plan_y_cm }
  }
  expect(at(pc.item.id)).toEqual({ x: 80 + dx, y: 60 + dy })
  expect(at(monitor.item.id)).toEqual({ x: 300, y: 250 })

  // 図も、読み込み直した後も、その位置
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    await expectBoxAt(planBox(page, '家具: 机'), px(40 + dx), px(30 + dy))
    const pcAt = itemBoxAt(80 + dx, 60 + dy, 45, 20)
    await expectBoxAt(planBox(page, '実物: PC'), pcAt.x, pcAt.y)
    const monitorAt = itemBoxAt(300, 250, 60, 20)
    await expectBoxAt(planBox(page, '実物: モニター'), monitorAt.x, monitorAt.y)
  }
})

test('結線図でつないだケーブルの長さと直線距離。遠いと「足りないかもしれません」。高さで距離が変わる', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  // 1 m 離して置く。高さは PC だけ（片方だけでは、距離に含めない）
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 100, y_cm: 150, height_cm: 72 })
  await placeItem(page, monitor.item.id, { room_id: roomId, x_cm: 200, y_cm: 150 })

  // 結線図で引いてつなぐ（汎用の HDMI ケーブルが入る）。つないだ線は、左のパネルの「詳細」に出る。長さを 2 m にする
  await page.goto(`/places/${placeId}`)
  await expect(diagram(page).getByRole('group', { name: /^機器: / })).toHaveCount(2)
  await dragIn(page, diagram(page), freePort(box(page, '機器: PC'), 'HDMI 出力'), freePort(box(page, '機器: モニター'), 'HDMI 入力'))
  const chosen = page.getByRole('region', { name: '選んだもの' })
  await expect(chosen.getByRole('heading', { name: 'ケーブル HDMI ケーブル' })).toBeVisible()
  await chosen.getByRole('textbox', { name: '長さ（cm）' }).fill('200')
  await chosen.getByRole('button', { name: '保存する' }).click()
  await expect(line(page, 'PC の HDMI 出力 — モニター の HDMI 入力（ケーブル: HDMI ケーブル（2 m））')).toBeAttached()

  // 帯の「配置図」で、部屋の配置図へ（部屋が 1 つなので、その部屋）→ 線のラベルに長さと直線距離。足りる
  await viewLink(page, '配置図').click()
  await expect(roomButton(page)).toHaveText(/書斎/)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${roomId}$`))
  await expect(plan(page).getByText('HDMI ケーブル（2 m）／直線 1 m', { exact: true })).toBeVisible()
  await openTab(page, '一覧')
  // 両端と距離の文は、一覧には出さない（選んだときに詳細に出す）
  await expect(listRow(page, 'HDMI ケーブル（2 m）')).not.toContainText('直線')
  await expect(listRow(page, 'HDMI ケーブル（2 m）').getByRole('img', { name: 'ケーブルが短い' })).toHaveCount(0)
  await expect(page.getByText(SHORT_TEXT)).toHaveCount(0)

  // 別の画面の代わりに API で、モニターを 250 cm 離す → 読み込み直すと、線と一覧に「足りないかもしれません」
  await placeItem(page, monitor.item.id, { room_id: roomId, x_cm: 350, y_cm: 150 })
  await page.reload()
  await expect(plan(page).getByText('HDMI ケーブル（2 m）／直線 250 cm', { exact: true })).toBeVisible()
  await expect(plan(page).getByText(SHORT_TEXT)).toBeVisible()
  await openTab(page, '一覧')
  await expect(listRow(page, 'HDMI ケーブル（2 m）').getByRole('img', { name: 'ケーブルが短い' })).toBeVisible()
  await expect(listRow(page, 'PC').getByRole('img', { name: 'ケーブルが短い' })).toBeVisible()

  // ケーブルの行を選ぶ → 詳細に、長さの欄、両端、距離、警告、「結線図で開く」。図の線に印（太い線）
  await listRow(page, 'HDMI ケーブル（2 m）').getByRole('button', { name: /^ケーブル / }).click()
  await expect(panel(page).getByRole('heading', { name: 'ケーブル HDMI ケーブル（2 m）' })).toBeVisible()
  await expect(panel(page).getByRole('textbox', { name: '長さ（cm）' })).toHaveValue('200')
  await expect(panel(page).getByText('PC — モニター', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('直線 250 cm', { exact: true })).toBeVisible()
  await expect(panel(page).getByText(SHORT_TEXT)).toBeVisible()
  await expect(panel(page).getByRole('link', { name: '結線図で開く' })).toHaveAttribute('href', `/places/${placeId}`)
  const marked = plan(page).locator('.react-flow__edge.is-selected')
  await expect(marked).toHaveCount(1)
  expect(await marked.locator('.react-flow__edge-path').evaluate((el) => getComputedStyle(el).strokeWidth)).toBe('5px')

  // モニターの高さを入れる（両方の高さがそろう）→ 高さの差 100 cm を含めた距離になる
  await selectItem(page, 'モニター')
  await panel(page).getByLabel('床からの高さ（cm）').fill('172')
  const raised = responseOf(page, 'PUT', `/api/items/${monitor.item.id}/placement`)
  await panel(page).getByRole('button', { name: '高さを保存する' }).click()
  expect((await raised).status()).toBe(200)
  // √(250² + 100²) ≒ 269.3
  await expect(plan(page).getByText('HDMI ケーブル（2 m）／直線 269.3 cm', { exact: true })).toBeVisible()
  await openTab(page, '一覧')
  await listRow(page, 'HDMI ケーブル（2 m）').getByRole('button', { name: /^ケーブル / }).click()
  await expect(panel(page).getByText('直線 269.3 cm', { exact: true })).toBeVisible()
  const graph = await getGraph(page, placeId)
  expect(graph.items.find((i) => i.id === monitor.item.id)?.height_cm).toBe(172)
})

test('実物を回すと、箱の幅と高さが入れ替わり、中心は変わらない', async ({ page, signIn }) => {
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 200, y_cm: 150 })
  await openPlan(page, placeId, roomId, 1)
  const b = planBox(page, '実物: PC')
  const before = itemBoxAt(200, 150, 45, 20)
  await expectBoxAt(b, before.x, before.y)
  expect(await boxSize(b)).toEqual([px(45), px(20)])

  await selectItem(page, 'PC')
  const rotated = responseOf(page, 'PUT', `/api/items/${pc.item.id}/placement`)
  await panel(page).getByRole('button', { name: '90 度回す' }).click()
  expect((await rotated).status()).toBe(200)
  await expect(panel(page).getByText('向き：90 度')).toBeVisible()

  // 幅と奥行きを入れ替えた箱。中心は (200, 150) のまま
  const after = itemBoxAt(200, 150, 20, 45)
  await expectBoxAt(b, after.x, after.y)
  await expect.poll(() => boxSize(b)).toEqual([px(20), px(45)])
  const shown = await boxAt(b)
  expect({ x: shown.x + px(20) / 2, y: shown.y + px(45) / 2 }).toEqual({ x: px(200), y: px(150) })
  const item = (await getGraph(page, placeId)).items.find((i) => i.id === pc.item.id)
  expect({ rotation: item?.rotation, x: item?.plan_x_cm, y: item?.plan_y_cm }).toEqual({ rotation: 90, x: 200, y: 150 })
})

test('家具を回すと、大きさが入れ替わり、上の実物も中心のまわりに回る。床の実物は変わらない', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  const deskId = await createFurniture(page, roomId, { name: '机', x_cm: 100, y_cm: 100, width_cm: 120, depth_cm: 60 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 300 })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 130, y_cm: 110 }) // 机の上
  await placeItem(page, monitor.item.id, { room_id: roomId, x_cm: 300, y_cm: 250 }) // 床
  await openPlan(page, placeId, roomId, 2)

  await selectFurniture(page, '机')
  await expect(panel(page).getByText('上に載っている実物（1 個）も、一緒に回ります')).toBeVisible()
  const body = await rotateSelectedFurniture(page, roomId)
  // 1 回の PUT で、机（大きさつき）と、上の PC（向きつき）だけ。床のモニターは送らない
  expect(body).toEqual({
    furniture: [{ id: deskId, x_cm: 130, y_cm: 70, width_cm: 60, depth_cm: 120 }],
    items: [{ id: pc.item.id, x_cm: 180, y_cm: 100, rotation: 90 }],
  })

  // サーバの内容（計画の式）：机 (130, 70) 60 × 120、PC (180, 100) 向き 90。モニターはそのまま
  const graph = await getGraph(page, placeId)
  const desk = graph.furniture.find((f) => f.id === deskId)!
  expect([desk.x_cm, desk.y_cm, desk.width_cm, desk.depth_cm]).toEqual([130, 70, 60, 120])
  const at = (id: number) => {
    const i = graph.items.find((x) => x.id === id)!
    return [i.plan_x_cm, i.plan_y_cm, i.rotation]
  }
  expect(at(pc.item.id)).toEqual([180, 100, 90])
  expect(at(monitor.item.id)).toEqual([300, 250, 0])

  // 図も、読み込み直した後も、その位置と大きさ（PC は 45 × 20 を入れ替えた 20 × 45）。家具は選ばれたまま
  await expect(panel(page).getByRole('heading', { name: '家具 机' })).toBeVisible()
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    await expectFurnitureBox(page, '机', 130, 70, 60, 120)
    await expectItemBox(page, 'PC', 180, 100, 20, 45)
    await expectItemBox(page, 'モニター', 300, 250, 60, 20)
  }
})

test('部屋を消すと、実物と結線は結線図に残り、新しい部屋に置ける', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, cableDef] = await Promise.all([PC, MONITOR, HDMI_CABLE].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const via = { definition_id: cableDef.id, x: 200, y: 0 }
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'), via)).status).toBe(201)
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await createFurniture(page, roomId, { name: '机', x_cm: 40, y_cm: 30, width_cm: 160, depth_cm: 70 })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 100, y_cm: 150 })
  await placeItem(page, monitor.item.id, { room_id: roomId, x_cm: 200, y_cm: 150 })

  // 入口から開くと、最初の部屋へ移る
  await page.goto(`/places/${placeId}/plan`)
  await expect(page).toHaveURL(new RegExp(`/plan/${roomId}$`))
  await expect(plan(page).getByRole('group', { name: /^実物: / })).toHaveCount(2)

  // 部屋を消す（管理のモーダル）→ 部屋が無いので、入口へ移る。モーダルは開いたまま。閉じると「まだありません」と「部屋を作る」
  const manage = await openManage(page, 'plan')
  await manageRow(manage, '書斎').getByRole('button', { name: '書斎を消す' }).click()
  await expect(manage.getByText('部屋を消すと、家具も消えます。置いてある実物は、置いていない状態に戻ります（実物と結線は残ります）')).toBeVisible()
  const removed = responseOf(page, 'DELETE', `/api/rooms/${roomId}`)
  await manage.getByRole('button', { name: '削除を確定する' }).click()
  expect((await removed).status()).toBe(200)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan\\?m=manage$`))
  await expect(manage.getByText('まだありません')).toBeVisible()
  await manage.getByRole('button', { name: '閉じる' }).click()
  await expect(manage).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan$`))
  await expect(page.getByText('まだありません')).toBeVisible()
  await expect(page.getByRole('button', { name: '部屋を作る' })).toBeVisible()
  let graph = await getGraph(page, placeId)
  expect(graph.rooms).toEqual([])
  expect(graph.furniture).toEqual([])
  expect(graph.items).toHaveLength(3)
  expect(graph.items.map((i) => i.room_id)).toEqual([null, null, null])
  expect(graph.connections).toHaveLength(2)

  // 結線図には、実物も線も残る（帯の「結線図」で移る）
  await viewLink(page, '結線図').click()
  await expect(diagram(page).getByRole('group', { name: /^機器: / })).toHaveCount(2)
  await expect(line(page, 'PC の HDMI 出力 — モニター の HDMI 入力（ケーブル: HDMI ケーブル（2 m））')).toBeAttached()

  // 新しい部屋を作る →「一覧」に、2 台とも「置いていません」と「この部屋に置く」。ケーブルは「この部屋に線がありません」（置くボタンは無い）
  await viewLink(page, '配置図').click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan$`))
  await page.getByRole('button', { name: '部屋を作る' }).click()
  const living = manageDialog(page, 'plan')
  await living.getByRole('textbox', { name: '部屋の名前' }).fill('居間')
  await living.getByRole('textbox', { name: '幅（cm）' }).fill('300')
  await living.getByRole('textbox', { name: '奥行き（cm）' }).fill('300')
  await living.getByRole('button', { name: '部屋を作る' }).click()
  await expect(living).toHaveCount(0)
  await expect(roomButton(page)).toHaveText(/居間/)
  const livingSize = await openManage(page, 'plan')
  await expect(manageRow(livingSize, '居間')).toContainText('300 × 300 cm')
  await livingSize.getByRole('button', { name: '閉じる' }).click()
  await expect(livingSize).toHaveCount(0)
  await openTab(page, '一覧')
  await expect(itemList(page).getByRole('listitem')).toHaveCount(3)
  for (const title of ['PC', 'モニター']) {
    await expect(listRow(page, title)).toContainText('置いていません')
    await expect(listRow(page, title).getByRole('button', { name: `${title}をこの部屋に置く`, exact: true })).toBeVisible()
  }
  await expect(listRow(page, 'HDMI ケーブル（2 m）')).toContainText('この部屋に線がありません')
  await expect(listRow(page, 'HDMI ケーブル（2 m）').getByRole('button')).toHaveCount(1)
  await expect(plan(page).getByRole('group', { name: /^実物: / })).toHaveCount(0)
  graph = await getGraph(page, placeId)
  expect(graph.connections).toHaveLength(2)
})

test('ほかの人の部屋には、届かない', async ({ page, other, signIn }) => {
  await signIn(page)
  await other.signIn()
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '寿限無の家')
  const roomId = await createRoom(page, placeId, '寿限無の書斎', 400, 300)
  const deskId = await createFurniture(page, roomId, { name: '机', x_cm: 40, y_cm: 30, width_cm: 160, depth_cm: 70 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 80, y_cm: 60 })
  const before = await getGraph(page, placeId)

  // 2 人目の利用者の、自分の場所・部屋・実物
  const theirDef = await createDefinition(other.page, { ...PC, name: '2 人目の PC' })
  const theirPlace = await createPlace(other.page, '2 人目の家')
  const theirRoom = await createRoom(other.page, theirPlace, '2 人目の部屋', 400, 300)
  const theirItem = await addItem(other.page, theirPlace, { definition_id: theirDef.id })

  const req = other.page.request
  // 1 人目の部屋の位置の保存、家具の追加 → 404
  const layout = await req.put(`/api/rooms/${roomId}/layout`, {
    headers: HEADERS,
    data: { furniture: [{ id: deskId, x_cm: 0, y_cm: 0 }], items: [{ id: pc.item.id, x_cm: 10, y_cm: 10 }] },
  })
  expect(layout.status()).toBe(404)
  const furniture = await req.post(`/api/rooms/${roomId}/furniture`, {
    headers: HEADERS,
    data: { name: '棚', x_cm: 0, y_cm: 0, width_cm: 50, depth_cm: 50 },
  })
  expect(furniture.status()).toBe(404)
  // 1 人目の部屋へ、自分の実物を置く → 422
  const intoTheirs = await req.put(`/api/items/${theirItem.item.id}/placement`, {
    headers: HEADERS,
    data: { room_id: roomId, x_cm: 100, y_cm: 100, rotation: 0, height_cm: null },
  })
  expect(intoTheirs.status()).toBe(422)
  // 1 人目の実物を、自分の部屋へ置く → 404
  const takeTheirs = await req.put(`/api/items/${pc.item.id}/placement`, {
    headers: HEADERS,
    data: { room_id: theirRoom, x_cm: 100, y_cm: 100, rotation: 0, height_cm: null },
  })
  expect(takeTheirs.status()).toBe(404)
  // 応答に、1 人目のものの名前が出ない
  for (const r of [layout, furniture, intoTheirs, takeTheirs]) expect(await r.text()).not.toContain('寿限無')

  // 1 人目の内容は、変わっていない
  expect(await getGraph(page, placeId)).toEqual(before)
  expect((await getGraph(other.page, theirPlace)).items.find((i) => i.id === theirItem.item.id)?.room_id).toBeNull()

  // 部屋の URL を開くと「場所が見つかりません」。部屋の名前も、場所の名前も出ない
  await other.page.goto(`/places/${placeId}/plan/${roomId}`)
  await expect(other.page.getByRole('heading', { name: '場所が見つかりません' })).toBeVisible()
  await expect(other.page.getByText('寿限無')).toHaveCount(0)
})

test('最初の読み込みに、図のライブラリも、配置図のコードも入らない', async ({ page, signIn }, testInfo) => {
  // 読み込むファイルの分かれ方は幅によらないので、desktop だけで確かめる
  test.skip(testInfo.project.name !== 'desktop', '幅によらない')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)

  // 読み込まれた JavaScript の URL を集める（e2e は、ビルドした dist を Apache で出す構成）
  const scripts: string[] = []
  page.on('response', (res) => {
    if (res.request().resourceType() === 'script') scripts.push(res.url())
  })
  // 中身に印のあるファイル。図のライブラリは React Flow のクラス名の接頭辞、配置図は PlanPanel の高さのフォームのクラス名
  const having = async (urls: string[], mark: string) => {
    const found: string[] = []
    for (const url of urls) if ((await (await page.request.get(url)).text()).includes(mark)) found.push(url)
    return found
  }
  const FLOW = 'react-flow__'
  const PLAN = 'plan-height-form'

  // 図の画面でないページ（「ページが見つかりません」）から始める
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible()
  const first = [...scripts]
  expect(first.length).toBeGreaterThan(0)
  expect(await having(first, FLOW)).toEqual([])
  expect(await having(first, PLAN)).toEqual([])

  // 場所と部屋を作り、画面の中の移動（読み込み直さない）で結線図へ → 図のライブラリは読み込まれるが、配置図のコードは、まだ
  const placeId = await createPlace(page, '居間')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 200, y_cm: 150 })
  await page.evaluate((path) => {
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, `/places/${placeId}`)
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
  await expect(box(page, '機器: PC')).toBeVisible()
  const diagramScripts = scripts.filter((u) => !first.includes(u))
  expect((await having(diagramScripts, FLOW)).length).toBeGreaterThan(0)
  expect(await having([...scripts], PLAN)).toEqual([])

  // 帯の「配置図」で配置図へ → 配置図のコードが、後から読み込まれる
  await viewLink(page, '配置図').click()
  await expect(planBox(page, '実物: PC')).toBeVisible()
  const later = scripts.filter((u) => !first.includes(u) && !diagramScripts.includes(u))
  expect(later.length).toBeGreaterThan(0)
  expect((await having(later, PLAN)).length).toBeGreaterThan(0)
})

test('幅 390 のタッチで、実物を置き、90 度回す', async ({ page, signIn }, testInfo) => {
  // タッチの操作は、幅 390 のタッチの端末（mobile）だけで確かめる。desktop には指が無い
  test.skip(testInfo.project.name !== 'mobile', 'タッチの端末だけ')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  const noSideScroll = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await openPlan(page, placeId, roomId, 0)
  await noSideScroll()

  // 「一覧」の PC の行をタップ →「詳細」に切り替わる。「この部屋に置く」をタップ → 部屋の真ん中に現れ、選ばれたまま。
  // 引き出したパネルで縮んだ図の枠の中に見えていて、押せる
  await page.getByRole('tab', { name: '一覧' }).tap()
  await listRow(page, 'PC').getByRole('button', { name: /^機器 PC/ }).tap()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  const placed = responseOf(page, 'PUT', `/api/items/${pc.item.id}/placement`)
  await panel(page).getByRole('button', { name: 'この部屋に置く' }).tap()
  expect((await placed).status()).toBe(200)
  const b = planBox(page, '実物: PC')
  await expect(b).toBeVisible()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await expect.poll(() => pressable(plan(page), b), '置いた箱が、図の枠の中に見えて、押せる').toBe(true)

  // パネルを閉じて、箱をタップして選ぶ → パネルが開く →「90 度回す」をタップ
  await closeSheet(page)
  await centerIn(plan(page), b)
  await b.tap()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await noSideScroll()
  const rotated = responseOf(page, 'PUT', `/api/items/${pc.item.id}/placement`)
  await panel(page).getByRole('button', { name: '90 度回す' }).tap()
  expect((await rotated).status()).toBe(200)
  await expect(panel(page).getByText('向き：90 度')).toBeVisible()
  const after = itemBoxAt(200, 150, 20, 45)
  await expectBoxAt(b, after.x, after.y)
  await noSideScroll()
  const item = (await getGraph(page, placeId)).items.find((i) => i.id === pc.item.id)
  expect({ room_id: item?.room_id, rotation: item?.rotation, x: item?.plan_x_cm, y: item?.plan_y_cm }).toEqual({
    room_id: roomId,
    rotation: 90,
    x: 200,
    y: 150,
  })
})

test('幅 390：家具や実物をタップして選ぶと、パネルが開き、選んだものが図の枠の中に見えて、押せる', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'タッチの端末だけ')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  // どちらも部屋の下の端（最初に全体を収めると、画面の下のほう。パネルを引き出すと、その後ろになる位置）
  await createFurniture(page, roomId, { name: '棚', x_cm: 20, y_cm: 240, width_cm: 100, depth_cm: 50 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 340, y_cm: 280 })
  await openPlan(page, placeId, roomId, 1)

  for (const [name, heading] of [
    ['家具: 棚', '家具 棚'],
    ['実物: PC', '機器 PC'],
  ] as const) {
    // パネルを閉じて、全体を収め直す（前の回で、選んだものを見せるために図が動いている）
    await closeSheet(page)
    await plan(page).getByRole('button', { name: '全体を収める' }).tap()
    const b = planBox(page, name)
    await centerIn(plan(page), b)
    await b.tap()
    await expect(panel(page).getByRole('heading', { name: heading })).toBeVisible()
    await expect(sidePanelOpen(page)).toBeVisible()
    await expect.poll(() => pressable(plan(page), b), `${name} が、縮んだ図の枠の中に見えて、押せる`).toBe(true)
  }
})

test('幅 390：家具を選んで「90 度回す」をタップできる。回した後の家具は、縮んだ図の枠の中に見えている', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'タッチの端末だけ')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  // 机は部屋の左下（最初に全体を収めると、画面の下のほう。パネルを引き出すと、その後ろになる位置）。上に PC
  await createFurniture(page, roomId, { name: '机', x_cm: 20, y_cm: 200, width_cm: 120, depth_cm: 60 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 50, y_cm: 230 })
  await openPlan(page, placeId, roomId, 1)
  const desk = planBox(page, '家具: 机')

  // 机をタップ → パネルが開き、机は縮んだ枠の中で押せる
  await centerIn(plan(page), desk)
  await desk.tap({ position: { x: 10, y: 10 } })
  await expect(panel(page).getByRole('heading', { name: '家具 机' })).toBeVisible()
  await expect(sidePanelOpen(page)).toBeVisible()
  await expect.poll(() => pressable(plan(page), desk), '机が、縮んだ図の枠の中に見えて、押せる').toBe(true)

  // 「90 度回す」をタップ → 机 (50, 170) 60 × 120。上の PC も回る
  const saved = responseOf(page, 'PUT', `/api/rooms/${roomId}/layout`)
  await panel(page).getByRole('button', { name: '90 度回す' }).tap()
  expect((await saved).status()).toBe(200)
  await expectFurnitureBox(page, '机', 50, 170, 60, 120)
  await expect(sidePanelOpen(page)).toBeVisible()
  // 回した後の机の全体が、縮んだ図の枠の中に見えている（パネルの後ろに隠れていない）。真ん中は押せる
  const inside = async () => {
    const d = await desk.boundingBox()
    const f = await plan(page).boundingBox()
    if (!d || !f) return false
    return d.x >= f.x && d.y >= f.y && d.x + d.width <= f.x + f.width && d.y + d.height <= f.y + f.height
  }
  await expect.poll(inside, '回した机の全体が、縮んだ図の枠の中にある').toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('家具や実物を引いて動かすだけでは、パネルを開かない。同じ箱を押すと、詳細に出る（幅 390 では「詳細」に切り替わって開く）', async ({ page, signIn }) => {
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await createFurniture(page, roomId, { name: '棚', x_cm: 60, y_cm: 60, width_cm: 100, depth_cm: 50 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 300, y_cm: 200 })
  await openPlan(page, placeId, roomId, 1)

  for (const [name, heading] of [
    ['家具: 棚', '家具 棚'],
    ['実物: PC', '機器 PC'],
  ] as const) {
    const b = planBox(page, name)
    const before = await boxAt(b)
    await expectDragKeepsPanel(page, plan(page), b, {
      moved: async () => {
        await expect.poll(async () => (await boxAt(b)).y).toBeGreaterThan(before.y)
      },
      empty: '図の中の家具か実物を選んでください',
      heading,
    })
    // 次の回のために、図の空いた所（左上の隅。部屋の外の地か、部屋の床）を押して、選ぶのをやめる
    await expect(panel(page).getByRole('button', { name: '選ぶのをやめる' })).toHaveCount(0)
    await plan(page).locator('.react-flow__pane').click({ position: { x: 4, y: 4 } })
    await expect(panel(page)).toHaveCount(0)
  }
})

test('実物を選んだまま、部屋の床から引いて図を動かしても、選んだまま（詳細が残る）', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'マウスで引くのは広い画面だけ')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await createFurniture(page, roomId, { name: '棚', x_cm: 60, y_cm: 60, width_cm: 100, depth_cm: 50 })
  const pc = await addItem(page, placeId, { definition_id: pcDef.id })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 300, y_cm: 200 })
  await openPlan(page, placeId, roomId, 1)
  await planBox(page, '実物: PC').click()
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  const viewport = plan(page).locator('.react-flow__viewport')
  const before = await viewport.getAttribute('style')
  // 部屋の床（左下。家具と実物の無い所）から、右上へ引く
  const room = (await plan(page).locator('.react-flow__node[data-id="room"]').boundingBox())!
  const from = { x: room.x + room.width * 0.15, y: room.y + room.height * 0.85 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y - 30, { steps: 5 })
  await page.mouse.move(from.x + 80, from.y - 60, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => viewport.getAttribute('style')).not.toBe(before)
  await expect(panel(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await expect(planBox(page, '実物: PC')).toHaveClass(/selected/)
})

test('帯の部屋のメニュー：開くと部屋のリンクが並び、押すとその部屋へ移る。Esc と外を押すと閉じる。部屋が多ければ一覧の中で巻く', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '自宅')
  const study = await createRoom(page, placeId, '書斎', 400, 300)
  const living = await createRoom(page, placeId, '居間', 500, 400)
  await openPlan(page, placeId, study, 0)
  await expect(roomButton(page)).toHaveText(/書斎/)
  await expect(roomButton(page)).toHaveAttribute('aria-expanded', 'false')

  // 開く → 2 つのリンク。いまの部屋に aria-current
  await roomButton(page).click()
  await expect(roomButton(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(roomList(page).getByRole('link')).toHaveText(['書斎', '居間'])
  await expect(roomList(page).getByRole('link', { name: '書斎' })).toHaveAttribute('aria-current', 'page')
  // Esc で閉じて、ボタンへ戻る
  await page.keyboard.press('Escape')
  await expect(roomList(page)).toHaveCount(0)
  await expect(roomButton(page)).toBeFocused()
  // 外（図の枠）を押すと閉じる
  await roomButton(page).click()
  await expect(roomList(page)).toBeVisible()
  // （幅 390 では帯の場所の名前が見えない（Task 7）ので、図の枠の左下の隅を押す。開いた一覧は枠の上の側に重なる）
  const frame = await plan(page).boundingBox()
  if (!frame) throw new Error('図の枠がありません')
  await page.mouse.click(frame.x + 5, frame.y + frame.height - 5)
  await expect(roomList(page)).toHaveCount(0)

  // 居間のリンクを押す → 居間へ移り、閉じる
  await chooseRoom(page, '居間')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${living}$`))
  await expect(roomButton(page)).toHaveText(/居間/)
  await expect(plan(page)).toBeVisible()

  // 部屋を 20 にする → 開いた一覧は、画面の幅に収まり、一覧の中で巻く
  for (let i = 3; i <= 20; i++) await createRoom(page, placeId, `部屋 ${i}`, 300, 300)
  await page.reload()
  await roomButton(page).click()
  await expect(roomList(page).getByRole('link')).toHaveCount(20)
  const popup = roomList(page).locator('..')
  const size = await popup.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, right: el.getBoundingClientRect().right, left: el.getBoundingClientRect().left }))
  expect(size.scroll).toBeGreaterThan(size.client)
  expect(size.left).toBeGreaterThanOrEqual(0)
  expect(size.right).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)
  // 最後の部屋は、一覧を巻くと見えて、押せる
  await roomList(page).getByRole('link', { name: '部屋 20' }).click()
  await expect(roomButton(page)).toHaveText(/部屋 20/)

  // 帯は 1 行（高さが 1 行分のまま）。横にはみ出さない
  const barBox = await bar(page).boundingBox()
  expect(barBox && barBox.height <= 49).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('別のタブで部屋が消された後の操作は、入口へ移って理由を出す', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '自宅')
  const study = await createRoom(page, placeId, '書斎', 400, 300)
  const living = await createRoom(page, placeId, '居間', 500, 400)
  // 家具を足す（「一覧」の表の下の「家具を足す」の節）
  const addFurniture = async (roomId: number) => {
    const form = await openFurniture(page)
    await form.getByLabel('家具の名前').fill('棚')
    await form.getByLabel('幅（cm）').fill('80')
    await form.getByLabel('奥行き（cm）').fill('40')
    const sent = responseOf(page, 'POST', `/api/rooms/${roomId}/furniture`)
    await furnitureSubmit(form).click()
    expect((await sent).status()).toBe(404)
  }

  // 書斎を開いたまま、別のタブの代わりに API で書斎を消す → 家具を足す → 残った居間へ移り、理由の文
  await openPlan(page, placeId, study, 0)
  await deleteRoom(page, study)
  await addFurniture(study)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${living}$`))
  await expect(roomButton(page)).toHaveText(/居間/)
  await expect(planNotice(page)).toHaveText(ROOM_GONE_TEXT)
  // 知らせは図を押し下げない（図の枠の上の端に重ねる）：知らせの上の端は、図の枠の中
  const noticeBox = await planNotice(page).boundingBox()
  const frameBox = await plan(page).boundingBox()
  expect(noticeBox && frameBox && noticeBox.y >= frameBox.y).toBe(true)
  // 読み込み直すと、文は出ない
  await page.reload()
  await expect(roomButton(page)).toHaveText(/居間/)
  await expect(plan(page)).toBeVisible()
  await expect(page.getByText(ROOM_GONE_TEXT)).toHaveCount(0)

  // 最後の部屋も消される → 入口（「まだありません」と「部屋を作る」）に、理由の文
  await deleteRoom(page, living)
  await addFurniture(living)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan$`))
  await expect(page.getByRole('button', { name: '部屋を作る' })).toBeVisible()
  await expect(planNotice(page)).toHaveText(ROOM_GONE_TEXT)
  await page.reload()
  await expect(page.getByRole('button', { name: '部屋を作る' })).toBeVisible()
  await expect(page.getByText(ROOM_GONE_TEXT)).toHaveCount(0)
  // サーバには、何も足されていない
  const graph = await getGraph(page, placeId)
  expect(graph.rooms).toEqual([])
  expect(graph.furniture).toEqual([])
})
