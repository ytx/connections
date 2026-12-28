import type { Page } from '@playwright/test'
import {
  test,
  expect,
  addItem,
  addToDiagram,
  connect,
  createDefinition,
  createDiagram,
  createPlace,
  createRoom,
  HEADERS,
  placeItem,
  firstDiagram,
  getGraph,
  portOf,
  positionOn,
  type DefinitionOver,
} from './fixtures'
import { barMenu, box, boxes, centerIn, closeSheet, diagram, dragIn, freePort, line, lines, makeDirect, manageDialog, manageRow, openManage, openTab, pickFromBar, sidePanel, takenPort, waitFitted } from './flow'

// 1 つの場所に、結線図を何枚でも（設計書 5.6）。図を選ぶ・作る・名前を変える・消す、載せる・外す、相手がこの図に無い線の印

const PC: DefinitionOver = {
  name: 'PC',
  ports: [
    { label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' },
    { label: 'LAN', shape: 'rj45', gender: 'female', standard: '' },
  ],
}
const MONITOR: DefinitionOver = {
  name: 'モニター',
  ports: [{ label: 'HDMI 入力', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' }],
}
const ROUTER: DefinitionOver = {
  name: 'ルーター',
  ports: [{ label: 'LAN 1', shape: 'rj45', gender: 'female', standard: '' }],
}

const menuButton = (page: Page) => barMenu(page, '結線図を選ぶ')
const chosen = (page: Page) => page.getByRole('region', { name: '選んだもの' })
const GONE = '結線図が見つかりません。ほかの画面で消された可能性があります'

// 帯のメニューで、結線図を選ぶ
async function chooseDiagram(page: Page, name: string) {
  await pickFromBar(page, '結線図を選ぶ', name)
  await expect(menuButton(page)).toHaveText(new RegExp(name))
}

// 場所に、PC・モニター・ルーター。PC はモニター（HDMI）とルーター（LAN）につながる。
// 「全体」に 3 台、「机」に PC だけ（別の位置）
async function prepare(page: Page) {
  const [pcDef, monitorDef, routerDef] = await Promise.all([PC, MONITOR, ROUTER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const router = await addItem(page, placeId, { definition_id: routerDef.id, x: 400, y: 250 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  expect((await connect(page, placeId, portOf(pc, 'LAN'), portOf(router, 'LAN 1'))).status).toBe(201)
  const desk = await createDiagram(page, placeId, '机')
  await addToDiagram(page, desk, [{ id: pc.item.id, x: -100, y: 60 }])
  return { placeId, whole, desk, pc, monitor, router }
}

test('同じ実物が 2 枚の図に別の位置で出る。相手が図に無い線は、端子の横に印。印から相手を載せると線になる', async ({ page, signIn }) => {
  await signIn(page)
  const { placeId, whole, desk, pc, monitor } = await prepare(page)

  // /places/:id は、最初の図（全体）へ移る。帯のメニューのボタンは、いまの図の名前
  await page.goto(`/places/${placeId}`)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}$`))
  await expect(menuButton(page)).toHaveText(/全体/)
  await expect(boxes(page)).toHaveCount(3)
  await waitFitted(diagram(page))
  await expect(lines(page)).toHaveCount(2)
  await expect(diagram(page).getByRole('button', { name: /^この図に無い相手: / })).toHaveCount(0)

  // メニューで「机」へ：箱は PC だけ。線は無く、2 つの端子に相手の印
  await chooseDiagram(page, '机')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${desk}$`))
  await expect(boxes(page)).toHaveCount(1)
  await waitFitted(diagram(page))
  await expect(lines(page)).toHaveCount(0)
  const pcBox = box(page, '機器: PC')
  await expect(takenPort(pcBox, 'HDMI 出力')).toBeAttached()
  const toMonitor = pcBox.getByRole('button', { name: 'この図に無い相手: モニター', exact: true })
  await expect(toMonitor).toBeVisible()
  await expect(pcBox.getByRole('button', { name: 'この図に無い相手: ルーター', exact: true })).toBeVisible()

  // 「一覧」：場所の実物の全部。この図に無い相手（モニター、ルーター）は、薄い行で「この図に無い」
  await openTab(page, '一覧')
  const rows = sidePanel(page).getByRole('region', { name: '実物', exact: true }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'モニター' })).toHaveClass(/is-off/)
  await expect(rows.filter({ hasText: 'モニター' })).toContainText('この図に無い')
  await expect(rows.filter({ hasText: 'PC' })).not.toHaveClass(/is-off/)

  // 印を押すと、「詳細」に相手の名前、相手が載っている図へのリンク、「この図に載せる」
  await closeSheet(page)
  const at = await centerIn(diagram(page), toMonitor)
  await page.mouse.click(at.x, at.y)
  await expect(chosen(page).getByRole('heading', { name: 'この図に無い相手: モニター' })).toBeVisible()
  await expect(chosen(page).getByText('PC の HDMI 出力 は、モニター につながっています')).toBeVisible()
  await expect(chosen(page).getByRole('link', { name: '全体', exact: true })).toHaveAttribute('href', `/places/${placeId}/diagrams/${whole}`)
  // 箱は選ばれていない（印だけを選ぶ）
  await expect(pcBox).not.toHaveClass(/selected/)
  await chosen(page).getByRole('button', { name: 'この図に載せる' }).click()
  // 直接つないだメス同士なので、線の名前には注意が続く
  await expect(diagram(page).getByRole('group', { name: /^PC の HDMI 出力 — モニター の HDMI 入力/ })).toBeAttached()
  await expect(toMonitor).toHaveCount(0)
  await expect(boxes(page)).toHaveCount(2)

  // 位置は図ごと：「机」で PC を動かしても、「全体」の PC は (0, 0) のまま
  await closeSheet(page)
  await dragIn(page, diagram(page), pcBox.getByText('PC', { exact: true }), { dx: 60, dy: 40 })
  await expect.poll(async () => positionOn(await getGraph(page, placeId), pc.item.id, desk)?.x).not.toBe(-100)
  const graph = await getGraph(page, placeId)
  expect(positionOn(graph, pc.item.id, whole)).toEqual({ x: 0, y: 0 })
  expect(positionOn(graph, monitor.item.id, desk)).toBeDefined()
})

test('「この図から外す」は、実物を消さない。外した実物は「一覧」の行から載せ直せる。部屋の実物をまとめて載せる', async ({ page, signIn }) => {
  await signIn(page)
  const { placeId, whole, desk, router } = await prepare(page)
  // 3 台とも、部屋「書斎」に置く（配置図）
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  for (const [i, item] of (await getGraph(page, placeId)).items.entries()) {
    await placeItem(page, item.id, { room_id: roomId, x_cm: 80 + 100 * i, y_cm: 150 })
  }

  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await expect(boxes(page)).toHaveCount(3)
  await waitFitted(diagram(page))
  // ルーターを選び、「この図から外す」（そばに、実物も結線も消えないと書いてある）
  await box(page, '機器: ルーター').getByText('ルーター', { exact: true }).click()
  await expect(chosen(page).getByText('図から外しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeVisible()
  await expect(chosen(page).getByRole('button', { name: '実物を消す' })).toBeVisible()
  await chosen(page).getByRole('button', { name: 'この図から外す' }).click()
  await expect(boxes(page)).toHaveCount(2)
  await expect(box(page, '機器: PC').getByRole('button', { name: 'この図に無い相手: ルーター', exact: true })).toBeAttached()
  const graph = await getGraph(page, placeId)
  expect(graph.items.map((i) => i.id)).toContain(router.item.id)
  expect(graph.connections).toHaveLength(2)

  // 「一覧」で、ルーターの行が薄くなる。行の「この図に載せる」で載せ直すと、印が線に戻る
  await openTab(page, '一覧')
  const list = sidePanel(page).getByRole('region', { name: '実物', exact: true })
  await expect(list.locator('li.is-off')).toHaveText([/ルーター/])
  await list.getByRole('button', { name: 'ルーターをこの図に載せる', exact: true }).click()
  await expect(list.locator('li.is-off')).toHaveCount(0)
  await expect(boxes(page)).toHaveCount(3)
  await expect(lines(page)).toHaveCount(2)

  // 「机」（PC だけ）で、部屋（書斎）の実物を 1 回でまとめて載せる → 3 台と線 2 本
  // 節は「一覧」の、実物の表の下。はじめは閉じていて、見出しのボタンで開く
  await chooseDiagram(page, '机')
  await openTab(page, '一覧')
  const rooms = sidePanel(page).getByRole('region', { name: '部屋の実物をまとめて載せる' })
  const roomsToggle = rooms.getByRole('button', { name: '部屋の実物をまとめて載せる', exact: true })
  const unfoldRooms = async () => {
    if ((await roomsToggle.getAttribute('aria-expanded')) !== 'true') await roomsToggle.click()
    await expect(roomsToggle).toHaveAttribute('aria-expanded', 'true')
  }
  await expect(roomsToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(rooms.getByRole('combobox', { name: '部屋' })).toHaveCount(0)
  await unfoldRooms()
  await rooms.getByRole('combobox', { name: '部屋' }).selectOption({ label: '書斎' })
  await rooms.getByRole('button', { name: 'この部屋の実物を載せる（2 個）' }).click()
  await expect(boxes(page)).toHaveCount(3)
  await expect(lines(page)).toHaveCount(2)
  const g = await getGraph(page, placeId)
  expect(g.diagram_items.filter((r) => r.diagram_id === desk)).toHaveLength(3)

  // 管理のモーダルで作ったばかりの空の図に、部屋（書斎）の実物をまとめて載せる → 3 台と線 2 本
  const created = await openManage(page, 'diagram')
  await created.getByRole('region', { name: '新しい結線図' }).getByRole('textbox', { name: '結線図の名前' }).fill('書斎の図')
  await created.getByRole('button', { name: '結線図を作る' }).click()
  await expect(created).toHaveCount(0)
  await expect(menuButton(page)).toHaveText(/書斎の図/)
  await expect(boxes(page)).toHaveCount(0)
  await openTab(page, '一覧')
  await unfoldRooms()
  await rooms.getByRole('combobox', { name: '部屋' }).selectOption({ label: '書斎' })
  await rooms.getByRole('button', { name: 'この部屋の実物を載せる（3 個）' }).click()
  await expect(boxes(page)).toHaveCount(3)
  await expect(lines(page)).toHaveCount(2)
  const fresh = (await getGraph(page, placeId)).diagrams.find((d) => d.name === '書斎の図')!
  expect((await getGraph(page, placeId)).diagram_items.filter((r) => r.diagram_id === fresh.id)).toHaveLength(3)
})

test('管理のモーダル（帯のメニューの「結線図を管理…」）で結線図を作る、名前を変える、消す。最後の 1 枚を消しても、場所は開ける', async ({ page, signIn }) => {
  await signIn(page)
  const def = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  await addItem(page, placeId, { definition_id: def.id })
  await page.goto(`/places/${placeId}`)
  await expect(boxes(page)).toHaveCount(1)
  // 左のパネルに「管理」のタブは無い
  await expect(page.getByRole('tab', { name: '管理' })).toHaveCount(0)

  // 作る → その図へ移って閉じる（空の図）
  let manage = await openManage(page, 'diagram')
  await expect(page).toHaveURL(/[?&]m=manage$/)
  await expect(manageRow(manage, '全体')).toContainText('いまの結線図')
  await manage.getByRole('region', { name: '新しい結線図' }).getByRole('textbox', { name: '結線図の名前' }).fill('テレビ')
  await manage.getByRole('button', { name: '結線図を作る' }).click()
  await expect(manage).toHaveCount(0)
  await expect(menuButton(page)).toHaveText(/テレビ/)
  await expect(page.getByText('この図に載っている実物はありません。「一覧」から載せるか、一覧の上の「足す」から新しく足してください')).toBeVisible()

  // 名前を変える（鉛筆で、その行が欄に替わる）
  manage = await openManage(page, 'diagram')
  await manageRow(manage, 'テレビ').getByRole('button', { name: 'テレビの名前を変える' }).click()
  await manage.getByRole('listitem').nth(1).getByRole('textbox', { name: '結線図の名前' }).fill('テレビのまわり')
  await manage.getByRole('button', { name: '保存する' }).click()
  await expect(manageRow(manage, 'テレビのまわり')).toBeVisible()
  await expect(menuButton(page)).toHaveText(/テレビのまわり/)

  // いま見ている図を消す（実物と結線は消えないと添える）→ 最初の図へ。モーダルは開いたまま
  await manageRow(manage, 'テレビのまわり').getByRole('button', { name: 'テレビのまわりを消す' }).click()
  await expect(manage.getByText('結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeVisible()
  await manage.getByRole('button', { name: '削除を確定する' }).click()
  await expect(menuButton(page)).toHaveText(/全体/)
  await expect(manage).toBeVisible()
  await expect(manage.getByRole('listitem')).toHaveCount(1)
  // 図は、最初の図（全体）に替わっている（モーダルの後ろ）
  await expect(boxes(page)).toHaveCount(1)

  // 最後の 1 枚を消す → 入口へ移り、開いたまま（「まだありません」）。閉じると、図の無い状態の画面。実物は残る
  await manageRow(manage, '全体').getByRole('button', { name: '全体を消す' }).click()
  await manage.getByRole('button', { name: '削除を確定する' }).click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}\\?m=manage$`))
  await expect(manage.getByText('まだありません')).toBeVisible()
  await manage.getByRole('button', { name: '閉じる' }).click()
  await expect(manage).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}$`))
  await expect(page.getByText('まだありません')).toBeVisible()
  // 図が無くても、帯のメニューは出る（項目は「結線図を管理…」だけ）
  await expect(menuButton(page)).toHaveText(/結線図を選ぶ/)
  expect((await getGraph(page, placeId)).items).toHaveLength(1)
  // 図の所の「結線図を作る」で、管理のモーダル → 作る
  await page.getByRole('button', { name: '結線図を作る' }).click()
  manage = manageDialog(page, 'diagram')
  await expect(manage).toBeVisible()
  await manage.getByRole('textbox', { name: '結線図の名前' }).fill('新しい図')
  await manage.getByRole('button', { name: '結線図を作る' }).click()
  await expect(menuButton(page)).toHaveText(/新しい図/)
  // 新しい図には、まだ何も載っていない。「一覧」の行から載せられる
  await openTab(page, '一覧')
  await sidePanel(page).getByRole('region', { name: '実物', exact: true }).getByRole('button', { name: /をこの図に載せる$/ }).click()
  await expect(boxes(page)).toHaveCount(1)
})

test('開いている図が別の画面で消されていたら、最初の図へ移り、理由の文を出す', async ({ page, signIn }) => {
  await signIn(page)
  const { placeId, whole, desk } = await prepare(page)
  await page.goto(`/places/${placeId}/diagrams/${desk}`)
  await expect(boxes(page)).toHaveCount(1)
  await waitFitted(diagram(page))
  // 別の画面（API）で消す
  const res = await page.request.delete(`/api/diagrams/${desk}`, { headers: HEADERS })
  expect(res.status()).toBe(200)
  // 箱を動かす（位置の保存が 404）→ 入口を通って、最初の図へ
  await closeSheet(page)
  await dragIn(page, diagram(page), box(page, '機器: PC').getByText('PC', { exact: true }), { dx: 50, dy: 30 })
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}$`))
  await expect(page.getByRole('group', { name: '結線図の知らせ' }).getByText(GONE)).toBeVisible()
  await expect(menuButton(page)).toHaveText(/全体/)
})

test('2 枚目の図でつないだ線は「全体」にも出る。2 枚目から外しても、図を消しても、実物と結線は残る。実物を消すと、どの図からも消える', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, routerDef] = await Promise.all([PC, MONITOR, ROUTER].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const router = await addItem(page, placeId, { definition_id: routerDef.id, x: 400, y: 250 })
  expect((await connect(page, placeId, portOf(pc, 'LAN'), portOf(router, 'LAN 1'))).status).toBe(201)
  // 「机」に PC とモニター（まだ、つないでいない）。「棚」に PC とルーター
  const desk = await createDiagram(page, placeId, '机')
  await addToDiagram(page, desk, [{ id: pc.item.id, x: 0, y: 0 }, { id: monitor.item.id, x: 400, y: 0 }])
  const shelf = await createDiagram(page, placeId, '棚')
  await addToDiagram(page, shelf, [{ id: pc.item.id, x: 0, y: 0 }, { id: router.item.id, x: 0, y: 250 }])
  // 直接つないだメス同士なので、線の名前には注意が続く
  const hdmi = (page: Page) => diagram(page).getByRole('group', { name: /^PC の HDMI 出力 — モニター の HDMI 入力/ })

  // 「机」で、PC の HDMI 出力からモニターの HDMI 入力へ引く（汎用の HDMI ケーブルが入る）→ 直接つなぐに変える
  await page.goto(`/places/${placeId}/diagrams/${desk}`)
  await expect(boxes(page)).toHaveCount(2)
  await waitFitted(diagram(page))
  await closeSheet(page)
  await dragIn(page, diagram(page), freePort(box(page, '機器: PC'), 'HDMI 出力'), freePort(box(page, '機器: モニター'), 'HDMI 入力'))
  await makeDirect(page)
  await expect(hdmi(page)).toBeAttached()
  await expect(hdmi(page)).toHaveAccessibleName(/注意: オスとメスの組み合わせが合いません$/)
  expect((await getGraph(page, placeId)).connections).toHaveLength(2)

  // 「全体」にも、同じ線が出る
  await chooseDiagram(page, '全体')
  await expect(boxes(page)).toHaveCount(3)
  await expect(hdmi(page)).toBeAttached()
  await expect(lines(page)).toHaveCount(2)

  // 「机」からモニターを外す → 「机」では印になる。「全体」には、モニターの箱も、線も残る
  await chooseDiagram(page, '机')
  await expect(boxes(page)).toHaveCount(2)
  await waitFitted(diagram(page))
  await closeSheet(page)
  await box(page, '機器: モニター').getByText('モニター', { exact: true }).click()
  await chosen(page).getByRole('button', { name: 'この図から外す' }).click()
  await expect(boxes(page)).toHaveCount(1)
  await expect(box(page, '機器: PC').getByRole('button', { name: 'この図に無い相手: モニター', exact: true })).toBeAttached()
  await chooseDiagram(page, '全体')
  await expect(box(page, '機器: モニター')).toBeVisible()
  await expect(hdmi(page)).toBeAttached()
  await expect(lines(page)).toHaveCount(2)

  // 「机」を消す → 最初の図（全体）へ。実物も結線も残る
  await chooseDiagram(page, '机')
  const manage = await openManage(page, 'diagram')
  await manageRow(manage, '机').getByRole('button', { name: '机を消す' }).click()
  await manage.getByRole('button', { name: '削除を確定する' }).click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}\\?m=manage$`))
  await manage.getByRole('button', { name: '閉じる' }).click()
  await expect(manage).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}$`))
  await expect(boxes(page)).toHaveCount(3)
  await expect(lines(page)).toHaveCount(2)
  let graph = await getGraph(page, placeId)
  expect(graph.diagrams.map((d) => d.name)).toEqual(['全体', '棚'])
  expect(graph.items).toHaveLength(3)
  expect(graph.connections).toHaveLength(2)

  // 「全体」でルーターを消す → 「棚」からも消える（PC の LAN の印も残らない）
  await waitFitted(diagram(page))
  await closeSheet(page)
  await box(page, '機器: ルーター').getByText('ルーター', { exact: true }).click()
  await chosen(page).getByRole('button', { name: '実物を消す' }).click()
  await expect(chosen(page).getByText('この実物の結線 1 本も消えます（すべての図から消えます）')).toBeVisible()
  await chosen(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(box(page, '機器: ルーター')).toHaveCount(0)
  await chooseDiagram(page, '棚')
  await expect(boxes(page)).toHaveCount(1)
  await expect(box(page, '機器: PC')).toBeVisible()
  await expect(box(page, '機器: ルーター')).toHaveCount(0)
  // PC の印は、モニター（この図に無い）の分だけ。ルーターの印は残らない
  await expect(diagram(page).getByRole('button', { name: /^この図に無い相手: / })).toHaveText([/モニター/])
  await expect(diagram(page).getByRole('button', { name: 'この図に無い相手: ルーター', exact: true })).toHaveCount(0)
  graph = await getGraph(page, placeId)
  expect(graph.items.map((i) => i.id)).toEqual([pc.item.id, monitor.item.id])
  expect(graph.diagram_items.filter((r) => r.item_id === router.item.id)).toEqual([])
  expect(graph.diagram_items.filter((r) => r.diagram_id === shelf).map((r) => r.item_id)).toEqual([pc.item.id])
})

test('ケーブルを定義から替えると、替わりのケーブルは、元のケーブルが載っていた図の全部に出る', async ({ page, signIn }) => {
  await signIn(page)
  const cable = (name: string, cm: number): DefinitionOver => ({
    kind: 'cable',
    name,
    cable_length_cm: cm,
    ports: [
      { label: '端 1', shape: 'hdmi', gender: 'male', standard: '' },
      { label: '端 2', shape: 'hdmi', gender: 'male', standard: '' },
    ],
  })
  const [pcDef, monitorDef, shortDef, longDef] = await Promise.all(
    [PC, MONITOR, cable('HDMI ケーブル', 200), cable('HDMI ケーブル 長い', 500)].map((d) => createDefinition(page, d)),
  )
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 500, y: 0 })
  // ケーブルをはさんでつなぐ（ケーブルは「全体」の (250, 0) に載る）
  const res = await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'), { definition_id: shortDef.id, x: 250, y: 0 })
  expect(res.status).toBe(201)
  const oldCable = (await getGraph(page, placeId)).items.find((i) => i.definition_id === shortDef.id)!
  // 「机」に 3 つ（ケーブルは (200, 100)）。「棚」には PC だけ（ケーブルは載せない）
  const desk = await createDiagram(page, placeId, '机')
  await addToDiagram(page, desk, [{ id: pc.item.id, x: 0, y: 0 }, { id: monitor.item.id, x: 500, y: 0 }, { id: oldCable.id, x: 200, y: 100 }])
  const shelf = await createDiagram(page, placeId, '棚')
  await addToDiagram(page, shelf, [{ id: pc.item.id, x: 0, y: 0 }])
  const ends = 'PC の HDMI 出力 — モニター の HDMI 入力'

  // 「机」で線を選び、長いケーブルに替える
  await page.goto(`/places/${placeId}/diagrams/${desk}`)
  await expect(boxes(page)).toHaveCount(2)
  await waitFitted(diagram(page))
  await line(page, `${ends}（ケーブル: HDMI ケーブル（2 m））`).focus()
  await page.keyboard.press('Enter')
  await chosen(page).getByRole('button', { name: 'ケーブルを替える' }).click()
  await chosen(page).getByRole('button', { name: 'HDMI ケーブル 長い', exact: true }).click()
  await expect(line(page, `${ends}（ケーブル: HDMI ケーブル 長い（5 m））`)).toBeAttached()
  await expect(box(page, 'ケーブル: HDMI ケーブル')).toBeVisible()

  // API：替わりのケーブルは「全体」と「机」に、元のケーブルの位置から +40 で載る。「棚」には載らない
  const graph = await getGraph(page, placeId)
  const newCable = graph.items.find((i) => i.definition_id === longDef.id)
  if (!newCable) throw new Error('替わりのケーブルがありません')
  const rows = graph.diagram_items.filter((r) => r.item_id === newCable.id).sort((a, b) => a.diagram_id - b.diagram_id)
  expect(rows).toEqual([
    { diagram_id: whole, item_id: newCable.id, x: 290, y: 40 },
    { diagram_id: desk, item_id: newCable.id, x: 240, y: 140 },
  ])
  expect(rows.map((r) => r.diagram_id)).not.toContain(shelf)

  // 「全体」でも、替わりのケーブルの線と、元のケーブルの箱
  await chooseDiagram(page, '全体')
  await expect(line(page, `${ends}（ケーブル: HDMI ケーブル 長い（5 m））`)).toBeAttached()
  await expect(box(page, 'ケーブル: HDMI ケーブル')).toBeVisible()
  // 「棚」には、どちらのケーブルも出ない
  await chooseDiagram(page, '棚')
  await expect(boxes(page)).toHaveCount(1)
  await expect(lines(page)).toHaveCount(0)
})

test('ほかの人の図は「見つかりません」。ほかの人の図へ載せる・外す・位置の保存・名前の変更・削除は 404 で、何も変わらない', async ({ page, other, signIn }) => {
  await signIn(page)
  await other.signIn()
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '寿限無の家')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const desk = await createDiagram(page, placeId, '寿限無の机')
  await addToDiagram(page, desk, [{ id: pc.item.id, x: 10, y: 20 }])
  const before = await getGraph(page, placeId)

  // 2 人目の利用者の、自分の場所・実物・図
  const theirDef = await createDefinition(other.page, { ...PC, name: '2 人目の PC' })
  const theirPlace = await createPlace(other.page, '2 人目の家')
  const theirItem = await addItem(other.page, theirPlace, { definition_id: theirDef.id })
  const theirWhole = await firstDiagram(other.page, theirPlace)
  const theirsBefore = await getGraph(other.page, theirPlace)

  const req = other.page.request
  const responses = [
    // 1 人目の図へ、自分の実物を載せる・1 人目の実物を載せる → 404
    await req.post(`/api/diagrams/${desk}/items`, { headers: HEADERS, data: { items: [{ id: theirItem.item.id, x: 0, y: 0 }] } }),
    await req.post(`/api/diagrams/${desk}/items`, { headers: HEADERS, data: { items: [{ id: monitor.item.id, x: 0, y: 0 }] } }),
    // 1 人目の図から外す → 404
    await req.delete(`/api/diagrams/${desk}/items/${pc.item.id}`, { headers: HEADERS }),
    // 1 人目の図の位置の保存 → 404
    await req.put(`/api/diagrams/${desk}/layout`, { headers: HEADERS, data: { items: [{ id: pc.item.id, x: 300, y: 300 }] } }),
    // 1 人目の図の名前の変更、削除 → 404
    await req.put(`/api/diagrams/${desk}`, { headers: HEADERS, data: { name: '乗っ取り' } }),
    await req.delete(`/api/diagrams/${desk}`, { headers: HEADERS }),
  ]
  for (const r of responses) expect(r.status()).toBe(404)
  // 自分の図へ、1 人目の実物を載せる → 422（無い実物と同じ）
  const intoMine = await req.post(`/api/diagrams/${theirWhole}/items`, { headers: HEADERS, data: { items: [{ id: pc.item.id, x: 0, y: 0 }] } })
  expect(intoMine.status()).toBe(422)
  // 応答に、1 人目のものの名前が出ない
  for (const r of [...responses, intoMine]) expect(await r.text()).not.toContain('寿限無')

  // どちらの内容も、変わっていない
  expect(await getGraph(page, placeId)).toEqual(before)
  expect(await getGraph(other.page, theirPlace)).toEqual(theirsBefore)

  // 1 人目の図の URL を開くと「場所が見つかりません」。自分の場所の URL に 1 人目の図の id を付けても「結線図が見つかりません」。
  // どちらも、1 人目の場所や図の名前は出ない
  await other.page.goto(`/places/${placeId}/diagrams/${desk}`)
  await expect(other.page.getByRole('heading', { name: '場所が見つかりません' })).toBeVisible()
  await expect(other.page.getByText('寿限無')).toHaveCount(0)
  await other.page.goto(`/places/${theirPlace}/diagrams/${desk}`)
  await expect(other.page.getByRole('heading', { name: '結線図が見つかりません' })).toBeVisible()
  await expect(other.page.getByText('寿限無')).toHaveCount(0)
})
