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
import { box, centerIn, closeSheet, diagram, dragIn, lines, openTab, sidePanel, takenPort, waitFitted } from './flow'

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

const bar = (page: Page) => page.getByRole('navigation', { name: '場所' })
const menuButton = (page: Page) => bar(page).getByRole('button', { name: '結線図を選ぶ' })
const chosen = (page: Page) => page.getByRole('region', { name: '選んだもの' })
const boxes = (page: Page) => diagram(page).getByRole('group', { name: /^(機器|ケーブル|アダプタ): / })
const GONE = '結線図が見つかりません。ほかの画面で消された可能性があります'

// 帯のメニューで、結線図を選ぶ
async function chooseDiagram(page: Page, name: string) {
  await menuButton(page).click()
  await bar(page).getByRole('list', { name: '結線図を選ぶ' }).getByRole('link', { name, exact: true }).click()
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

  // 「一覧」：相手がこの図に無い線も、相手の名前つきで読める
  await openTab(page, '一覧')
  const rows = sidePanel(page).getByRole('region', { name: '結線', exact: true }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('相手: （この図に無い）モニター')

  // 印を押すと、「選択」に相手の名前、相手が載っている図へのリンク、「この図に載せる」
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

test('「この図から外す」は、実物を消さない。外した実物は「足す」から載せ直せる。部屋の実物をまとめて載せる', async ({ page, signIn }) => {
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

  // 「足す」の「この図に無い実物」に、ルーター。載せ直すと、印が線に戻る
  await openTab(page, '足す')
  const off = sidePanel(page).getByRole('region', { name: 'この図に無い実物' })
  await expect(off.getByRole('listitem')).toHaveText([/ルーター/])
  await off.getByRole('button', { name: '載せる', exact: true }).click()
  await expect(off.getByText('この図に無い実物はありません')).toBeVisible()
  await expect(boxes(page)).toHaveCount(3)
  await expect(lines(page)).toHaveCount(2)

  // 「机」（PC だけ）で、部屋（書斎）の実物を 1 回でまとめて載せる → 3 台と線 2 本
  await chooseDiagram(page, '机')
  await openTab(page, '足す')
  const rooms = sidePanel(page).getByRole('group', { name: '部屋の実物をまとめて載せる' })
  await rooms.getByRole('combobox', { name: '部屋' }).selectOption({ label: '書斎' })
  await rooms.getByRole('button', { name: 'この部屋の実物を載せる（2 個）' }).click()
  await expect(boxes(page)).toHaveCount(3)
  await expect(lines(page)).toHaveCount(2)
  const g = await getGraph(page, placeId)
  expect(g.diagram_items.filter((r) => r.diagram_id === desk)).toHaveLength(3)
})

test('「管理」で結線図を作る、名前を変える、消す。最後の 1 枚を消しても、場所は開ける', async ({ page, signIn }) => {
  await signIn(page)
  const def = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  await addItem(page, placeId, { definition_id: def.id })
  await page.goto(`/places/${placeId}`)
  await expect(boxes(page)).toHaveCount(1)

  // 作る → その図へ移る（空の図）
  await openTab(page, '管理')
  const manage = sidePanel(page)
  await expect(manage.getByRole('heading', { name: '全体' })).toBeVisible()
  await manage.getByRole('button', { name: '結線図を足す' }).click()
  await manage.getByRole('textbox', { name: '結線図の名前' }).fill('テレビ')
  await manage.getByRole('button', { name: '結線図を作る' }).click()
  await expect(menuButton(page)).toHaveText(/テレビ/)
  await expect(page.getByText('この図に載っている実物はありません。「足す」のタブから載せてください')).toBeVisible()

  // 名前を変える
  await openTab(page, '管理')
  await manage.getByRole('button', { name: '名前を変える' }).click()
  await manage.getByRole('textbox', { name: '結線図の名前' }).fill('テレビのまわり')
  await manage.getByRole('button', { name: '保存する' }).click()
  await expect(manage.getByRole('heading', { name: 'テレビのまわり' })).toBeVisible()
  await expect(menuButton(page)).toHaveText(/テレビのまわり/)

  // 消す（実物と結線は消えないと添える）→ 最初の図へ
  await manage.getByRole('button', { name: '結線図を消す' }).click()
  await expect(manage.getByText('結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeVisible()
  await manage.getByRole('button', { name: '削除を確定する' }).click()
  await expect(menuButton(page)).toHaveText(/全体/)
  await expect(boxes(page)).toHaveCount(1)

  // 最後の 1 枚を消す → 図の無い状態の画面。実物は残る。「管理」から作れる
  await openTab(page, '管理')
  await manage.getByRole('button', { name: '結線図を消す' }).click()
  await manage.getByRole('button', { name: '削除を確定する' }).click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}$`))
  await expect(page.getByText('結線図がありません')).toBeVisible()
  await expect(menuButton(page)).toHaveCount(0)
  await expect(manage.getByRole('heading', { name: '結線図を作る' })).toBeVisible()
  expect((await getGraph(page, placeId)).items).toHaveLength(1)
  await manage.getByRole('textbox', { name: '結線図の名前' }).fill('新しい図')
  await manage.getByRole('button', { name: '結線図を作る' }).click()
  await expect(menuButton(page)).toHaveText(/新しい図/)
  // 新しい図には、まだ何も載っていない。「足す」から載せられる
  await openTab(page, '足す')
  await sidePanel(page).getByRole('region', { name: 'この図に無い実物' }).getByRole('button', { name: '載せる', exact: true }).click()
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
