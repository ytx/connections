import type { Locator, Page } from '@playwright/test'
import { test, expect, addItem, connect, createDefinition, createPlace, createRoom, firstDiagram, getGraph, placeItem, portOf, type DefinitionOver } from './fixtures'
import { bar, barMenu, box, boxAt, closeSheet, diagram, dragIn, freePort, lines, pickFromBar, viewLink, waitFitted } from './flow'

// 種類で絞る（設計書 5.6、5.7）。?only= は URL に入り、読み込み直しても、結線図と配置図を行き来しても残る

const PC: DefinitionOver = {
  name: 'PC',
  ports: [
    { label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' },
    { label: '電源', shape: 'iec-c13-c14', gender: 'male', standard: '' },
  ],
}
const MONITOR: DefinitionOver = {
  name: 'モニター',
  ports: [{ label: 'HDMI 入力', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' }],
}
const TAP: DefinitionOver = {
  name: '電源タップ',
  ports: [{ label: 'AC 1', shape: 'iec-c13-c14', gender: 'female', standard: '' }],
}

const filterButton = (page: Page) => barMenu(page, '種類で絞る')
const plan = (page: Page) => page.getByRole('region', { name: '配置図', exact: true })
// 薄く描いた箱（data-dim）か
const dimmed = (b: Locator) => b.locator('[data-dim="true"]').first()

// 帯の「絞る」で選ぶ
const choose = (page: Page, label: string) => pickFromBar(page, '種類で絞る', label)

// PC・モニター・電源タップ。PC の HDMI 出力 → モニター（映像）、PC の電源 → タップ（電源）。3 台とも書斎に置く
async function prepare(page: Page) {
  const [pcDef, monitorDef, tapDef] = await Promise.all([PC, MONITOR, TAP].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const tap = await addItem(page, placeId, { definition_id: tapDef.id, x: 400, y: 250 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  expect((await connect(page, placeId, portOf(pc, '電源'), portOf(tap, 'AC 1'))).status).toBe(201)
  const room = await createRoom(page, placeId, '書斎', 400, 300)
  await placeItem(page, pc.item.id, { room_id: room, x_cm: 100, y_cm: 100 })
  await placeItem(page, monitor.item.id, { room_id: room, x_cm: 300, y_cm: 100 })
  await placeItem(page, tap.item.id, { room_id: room, x_cm: 100, y_cm: 250 })
  return { placeId, whole, room }
}

test('「電源」に絞ると、HDMI の線が消えて電源の線が残る。箱は動かない。読み込み直しても、配置図へ移っても絞ったまま', async ({ page, signIn }) => {
  await signIn(page)
  const { placeId, whole, room } = await prepare(page)
  // 直接つないだ HDMI（メスとメス）は、名前に注意が続く
  const hdmi = /^PC の HDMI 出力 — モニター の HDMI 入力/
  const power = 'PC の 電源 — 電源タップ の AC 1'

  // 図の画面でないページ（「ページが見つかりません」）から図を開く（絞り方を変えても履歴を足さないことを、戻るで確かめるため）
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible()
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))
  await expect(lines(page)).toHaveCount(2)
  await expect(diagram(page).getByRole('group', { name: hdmi })).toBeAttached()
  // 絞っていないときは、じょうごのアイコンだけ（名前は「種類で絞る：すべて」、説明は「種類で絞る」）
  await expect(filterButton(page)).toHaveAccessibleName('種類で絞る：すべて')
  await expect(filterButton(page)).toHaveAttribute('title', '種類で絞る')
  const monitorBox = box(page, '機器: モニター')
  const before = await boxAt(monitorBox)

  await choose(page, '電源')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}\\?only=power$`))
  await expect(filterButton(page)).toHaveText(/電源/)
  await expect(filterButton(page)).toHaveAttribute('data-active', 'true')
  // 絞っていても、帯は 1 行に収まる（幅 390 でも横にはみ出さない）
  const fits = await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= 50)
  expect(fits).toBe(true)
  // ボタンの名前に、いまの値が入る
  // （絞っていることは、名前の「絞り込み中」でも伝える）
  await expect(bar(page).getByRole('button', { name: '種類で絞る：電源（絞り込み中）', exact: true })).toBeVisible()
  // HDMI の線は描かない（DOM に無い）。電源の線は残る
  await expect(lines(page)).toHaveCount(1)
  await expect(diagram(page).locator('.react-flow__edge')).toHaveCount(1)
  await expect(diagram(page).getByRole('group', { name: hdmi })).toHaveCount(0)
  await expect(diagram(page).getByRole('group', { name: power, exact: true })).toBeAttached()
  // 箱は消さず、電源の端子を持たないモニターは薄い。位置は変わらない（収め直さない）
  await expect(monitorBox).toBeVisible()
  await expect(dimmed(monitorBox)).toBeAttached()
  await expect(dimmed(box(page, '機器: 電源タップ'))).toHaveCount(0)
  expect(await boxAt(monitorBox)).toEqual(before)

  // 薄い箱も、動かせる
  await closeSheet(page)
  await dragIn(page, diagram(page), monitorBox.getByText('モニター', { exact: true }), { dx: 60, dy: 40 })
  await expect.poll(async () => (await boxAt(monitorBox)).x).not.toBe(before.x)

  // 読み込み直しても絞ったまま
  await page.reload()
  await waitFitted(diagram(page))
  await expect(filterButton(page)).toHaveText(/電源/)
  await expect(lines(page)).toHaveCount(1)

  // 帯の「配置図」で移っても絞ったまま（部屋の配置図にも引き継ぐ）
  await viewLink(page, '配置図').click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${room}\\?only=power$`))
  await waitFitted(plan(page))
  await expect(filterButton(page)).toHaveText(/電源/)
  await expect(plan(page).locator('.react-flow__edge')).toHaveCount(1)
  await expect(dimmed(plan(page).locator('.react-flow__node[data-id^="item-"]', { hasText: 'モニター' }))).toBeAttached()

  // 「すべて」に戻すと、両方の線
  await choose(page, 'すべて')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${room}$`))
  await expect(plan(page).locator('.react-flow__edge')).toHaveCount(2)

  // 絞り方を変えても履歴を足さない：戻ると、絞り方の違う同じページではなく、配置図へ移る前のページ
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}\\?only=power$`))
  await page.goBack()
  await expect(page).toHaveURL(/\/no-such-page$/)
})

test('絞っている間に、仲間でない端子どうしをつなぐと「表示されません」と知らせる。絞り方を変えると消える', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, tapDef] = await Promise.all([PC, MONITOR, TAP].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const tap = await addItem(page, placeId, { definition_id: tapDef.id, x: 400, y: 250 })
  expect((await connect(page, placeId, portOf(pc, '電源'), portOf(tap, 'AC 1'))).status).toBe(201)
  const notices = page.getByRole('group', { name: '結線図の知らせ' })
  const hidden = 'つなぎました。いまの絞り込み（電源）では表示されません'
  const hdmi = /^PC の HDMI 出力 — モニター の HDMI 入力/

  await page.goto(`/places/${placeId}/diagrams/${whole}?only=power`)
  await waitFitted(diagram(page))
  await expect(lines(page)).toHaveCount(1)

  // 電源に絞ったまま、HDMI どうしを引く → すぐつながる（汎用の HDMI ケーブルが入る）。線は出ず、知らせ。見えない線は選ばない
  await closeSheet(page)
  await dragIn(page, diagram(page), freePort(box(page, '機器: PC'), 'HDMI 出力'), freePort(box(page, '機器: モニター'), 'HDMI 入力'))
  await expect(notices.getByText(hidden)).toBeVisible()
  await expect(notices.getByText('HDMI ケーブル をはさんでつなぎました')).toBeVisible()
  await expect(diagram(page).getByRole('group', { name: hdmi })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '選んだもの' })).toHaveCount(0)
  // 電源の結線 1 本と、HDMI ケーブルをはさんだ 2 本
  expect((await getGraph(page, placeId)).connections).toHaveLength(3)

  // 「すべて」に変える → 知らせは消え、HDMI の線が出る
  await choose(page, 'すべて')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}$`))
  await expect(notices.getByText(hidden)).toHaveCount(0)
  await expect(diagram(page).getByRole('group', { name: hdmi })).toBeAttached()
  await expect(lines(page)).toHaveCount(2)
})
