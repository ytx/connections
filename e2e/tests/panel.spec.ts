import type { Locator, Page } from '@playwright/test'
import { test, expect, addItem, addToDiagram, connect, createDefinition, createDiagram, createPlace, createRoom, firstDiagram, getGraph, placeItem, portOf, type DefinitionOver } from './fixtures'
import {
  banner,
  bar,
  barMenu,
  bottomBar,
  box,
  boxes,
  centerIn,
  closeSheet,
  diagram,
  dialog,
  expectSheetClosed,
  freePort,
  line,
  lines,
  noPageScroll,
  addInput,
  defSection,
  defsDialog,
  openDefinitions,
  openPlacesModal,
  placesDialog,
  openTab,
  panelTab,
  panelTabs,
  pickFromBar,
  placeButton,
  pressable,
  sidePanel,
  tabUntil,
  viewLink,
  waitFitted,
} from './flow'

// 図の画面の構成（設計書 5.12）：上の帯、左のパネル（幅 768 px 未満では下から引き出す）、残りの全部が図の枠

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
const HDMI_CABLE: DefinitionOver = {
  kind: 'cable',
  name: 'HDMI ケーブル',
  cable_length_cm: 200,
  ports: [
    { label: '端 1', shape: 'hdmi', gender: 'male', standard: '' },
    { label: '端 2', shape: 'hdmi', gender: 'male', standard: '' },
  ],
}

const plan = (page: Page) => page.getByRole('region', { name: '配置図', exact: true })
const chosen = (page: Page) => page.getByRole('region', { name: '選んだもの' })
const opener = (page: Page) => sidePanel(page).getByRole('button', { name: 'パネルを開く' })
const closer = (page: Page) => sidePanel(page).getByRole('button', { name: 'パネルをたたむ' })

type Rect = { x: number; y: number; width: number; height: number }
async function rect(l: Locator): Promise<Rect> {
  const r = await l.boundingBox()
  if (!r) throw new Error('要素が描かれていません')
  return r
}
// 画面の座標の比べ（小数の丸めの分、1 px まで許す）
const near = (actual: number, expected: number, what: string) => expect(Math.abs(actual - expected), `${what}（${actual} と ${expected}）`).toBeLessThanOrEqual(1)

test('広い画面：図の枠は、帯とパネルを除いた残りの全部。ページはスクロールしない。たたむと枠が広がり、読み込み直しても、配置図へ移っても、たたんだまま', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '横に置く形だけ')
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const room = await createRoom(page, placeId, '書斎', 400, 300)
  await placeItem(page, pc.item.id, { room_id: room, x_cm: 100, y_cm: 100 })
  const viewport = page.viewportSize()!

  // 枠（frame）が、帯の下から画面の下の端まで、左の端（left）から画面の右の端まで
  const fills = async (frame: Locator, left: number) => {
    const f = await rect(frame)
    const b = await rect(banner(page))
    near(f.y, b.y + b.height, '枠の上の端は、帯の下の端')
    near(f.y + f.height, viewport.height, '枠の下の端は、画面の下の端')
    near(f.x, left, '枠の左の端')
    near(f.x + f.width, viewport.width, '枠の右の端は、画面の右の端')
    expect(await noPageScroll(page)).toBe(true)
    return f
  }

  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))
  // パネルは左に、幅 360 px で、帯の下から画面の下の端まで
  const p = await rect(sidePanel(page))
  near(p.x, 0, 'パネルの左の端')
  near(p.width, 360, 'パネルの幅')
  near(p.y + p.height, viewport.height, 'パネルの下の端')
  const open = await fills(diagram(page), p.x + p.width)

  // 開け閉めのボタンは、開いていても、たたんでいても、画面の左下の同じ位置（左上の角が同じ）。
  // 開いているときは、パネルの下の端の帯（詳細の中身に重ならない）。たたんだときは、図の左下（図の操作と著作の表示に重ならない）
  const closerBox = await rect(closer(page))
  expect(closerBox.x).toBeLessThan(p.x + 24)
  near(closerBox.y + closerBox.height + 8, viewport.height, 'ボタンの下の端は、画面の下の端から 8 px')
  const lowerBox = await rect(sidePanel(page).getByRole('region', { name: '詳細', exact: true }))
  expect(lowerBox.y + lowerBox.height, '詳細の下の端は、ボタンより上').toBeLessThanOrEqual(closerBox.y)
  const apart = (a: Rect, b: Rect) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

  // たたむ → 枠が画面の幅いっぱいに広がる。覚える（cx.panel）
  await closer(page).click()
  await expect(opener(page)).toBeVisible()
  const openerBox = await rect(opener(page))
  near(openerBox.x, closerBox.x, 'たたんだときのボタンの左の端')
  near(openerBox.y, closerBox.y, 'たたんだときのボタンの上の端')
  for (const other of [diagram(page).locator('.react-flow__controls'), diagram(page).locator('.react-flow__attribution')]) {
    expect(apart(openerBox, await rect(other)), '図の操作・著作の表示に重ならない').toBe(true)
  }
  await expect(page.locator('aside [role=tab]')).toHaveCount(0)
  await expect.poll(async () => (await rect(diagram(page))).width).toBeGreaterThan(open.width)
  await fills(diagram(page), 0)
  expect(await page.evaluate(() => localStorage.getItem('cx.panel'))).toBe('closed')

  // 読み込み直しても、たたんだまま
  await page.reload()
  await waitFitted(diagram(page))
  await expect(opener(page)).toBeVisible()
  await fills(diagram(page), 0)

  // 配置図へ移っても、たたんだまま。枠は、同じく残りの全部
  await viewLink(page, '配置図').click()
  await waitFitted(plan(page))
  await expect(opener(page)).toBeVisible()
  await fills(plan(page), 0)

  // 開く → 枠は、パネルの右の残りに戻る。読み込み直しても、開いたまま
  await opener(page).click()
  await expect(closer(page)).toBeVisible()
  await fills(plan(page), 360)
  await page.reload()
  await waitFitted(plan(page))
  await expect(closer(page)).toBeVisible()
  await fills(plan(page), 360)
})

test('広い画面：パネルの右の境目を引くと幅が変わり、読み込み直しても同じ。上の段と下の段の境目も引ける。どちらもキーボードで動き、2 回続けて押すと最初の値に戻る。図の倍率と位置は変わらない', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', '境目は広い画面だけ')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))

  const widthHandle = sidePanel(page).getByRole('separator', { name: 'パネルの幅' })
  const splitHandle = sidePanel(page).getByRole('separator', { name: '一覧と詳細の境目' })
  const upper = sidePanel(page).locator('.side-panel-upper')
  const lower = sidePanel(page).getByRole('region', { name: '詳細' })
  const viewportTransform = () => diagram(page).locator('.react-flow__viewport').evaluate((el) => (el as HTMLElement).style.transform)
  const stored = (key: string) => page.evaluate((k) => localStorage.getItem(k), key)
  // 上の段の割合（上の段と下の段の高さから）
  const share = async () => {
    const u = await rect(upper)
    const l = await rect(lower)
    return u.height / (u.height + l.height)
  }
  // 境目の真ん中から、dx・dy だけ引く
  const dragBy = async (handle: Locator, dx: number, dy: number) => {
    const h = await rect(handle)
    const x = h.x + h.width / 2
    const y = h.y + h.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y + dy / 2)
    await page.mouse.move(x + dx, y + dy)
    await page.mouse.up()
  }

  // はじめは 360 px。境目は、パネルの右の線の上
  near((await rect(sidePanel(page))).width, 360, 'パネルの幅')
  await expect(widthHandle).toHaveAttribute('aria-valuenow', '360')
  const before = await viewportTransform()

  // 右へ 120 px 引く → 480 px。図の枠は、その右の残り。図の倍率と位置は変わらない。覚える
  await dragBy(widthHandle, 120, 0)
  await expect(widthHandle).toHaveAttribute('aria-valuenow', '480')
  near((await rect(sidePanel(page))).width, 480, '引いた後のパネルの幅')
  near((await rect(diagram(page))).x, 480, '引いた後の図の枠の左の端')
  expect(await viewportTransform()).toBe(before)
  expect(await stored('cx.panel.w')).toBe('480')

  // 読み込み直しても 480 px
  await page.reload()
  await waitFitted(diagram(page))
  near((await rect(sidePanel(page))).width, 480, '読み込み直した後のパネルの幅')

  // キーボード：← で 16 px ずつ。Home で 240 px（端）
  await widthHandle.focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(widthHandle).toHaveAttribute('aria-valuenow', '448')
  near((await rect(sidePanel(page))).width, 448, '← の後のパネルの幅')
  await page.keyboard.press('Home')
  near((await rect(sidePanel(page))).width, 240, 'Home の後のパネルの幅')
  expect(await stored('cx.panel.w')).toBe('240')
  // 2 回続けて押すと 360 px に戻り、覚えた値を消す
  await widthHandle.dblclick()
  await expect(widthHandle).toHaveAttribute('aria-valuenow', '360')
  near((await rect(sidePanel(page))).width, 360, '戻した後のパネルの幅')
  expect(await stored('cx.panel.w')).toBeNull()

  // 上の段と下の段：はじめは半々。下へ 80 px 引くと、上の段が 80 px 高くなる
  expect(await share()).toBeCloseTo(0.5, 1)
  const u0 = (await rect(upper)).height
  await dragBy(splitHandle, 0, 80)
  await expect.poll(async () => (await rect(upper)).height).toBeGreaterThan(u0 + 79)
  expect((await rect(upper)).height).toBeLessThan(u0 + 81)
  const afterDrag = await share()
  expect(Number(await stored('cx.panel.split'))).toBeCloseTo(afterDrag, 2)
  // ↑ で 16 px 分、上へ
  await splitHandle.focus()
  await page.keyboard.press('ArrowUp')
  near((await rect(upper)).height, u0 + 64, '↑ の後の上の段の高さ')
  // 読み込み直しても同じ分け方
  const kept = await share()
  await page.reload()
  await waitFitted(diagram(page))
  expect(await share()).toBeCloseTo(kept, 2)
  // End で 8 割。2 回続けて押すと半々に戻り、覚えた値を消す
  await splitHandle.focus()
  await page.keyboard.press('End')
  await expect(splitHandle).toHaveAttribute('aria-valuenow', '80')
  expect(await share()).toBeCloseTo(0.8, 2)
  await splitHandle.dblclick()
  await expect(splitHandle).toHaveAttribute('aria-valuenow', '50')
  expect(await share()).toBeCloseTo(0.5, 2)
  expect(await stored('cx.panel.split')).toBeNull()
})

test('広い画面：キーボードだけで、一覧の上の入力から「一覧」の行へ進み、実物と線を選び（焦点は行に残り、下の段の詳細に出る）、詳細で線を外す', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'キーボードの操作は幅によらない')
  await signIn(page)
  const [pcDef, monitorDef, cableDef] = await Promise.all([PC, MONITOR, HDMI_CABLE].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 500, y: 0 })
  const via = { definition_id: cableDef.id, x: 250, y: 0 }
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'), via)).status).toBe(201)
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))
  const lineName = 'PC の HDMI 出力 — モニター の HDMI 入力（ケーブル: HDMI ケーブル（2 m））'
  await expect(line(page, lineName)).toBeAttached()

  const panel = sidePanel(page)
  const listRegion = (name: string) => panel.getByRole('region', { name, exact: true })
  // 上の段（「一覧」のまとまり）が見えている
  const upperShown = async () => {
    await expect(listRegion('一覧')).toBeVisible()
    await expect(panel.getByRole('heading', { name: '一覧', level: 2, exact: true })).toBeVisible()
  }

  // 上の段は「一覧」だけなので、タブの並びは無く、見出し「一覧」（「足す」のタブは無い。「詳細」は下の段）
  await expect(panel.getByRole('tablist')).toHaveCount(0)
  await expect(panel.getByRole('tab')).toHaveCount(0)
  await upperShown()
  // ページの先頭から Tab で、一覧の上の入力（足す）へ入れる
  await expect(addInput(page)).not.toBeFocused()
  await tabUntil(page, addInput(page))
  await expect(panel.getByRole('heading', { name: '実物', exact: true })).toBeVisible()

  // 一覧は、実物の 1 つの並び（「結線」の段は無い）
  await expect(listRegion('結線')).toHaveCount(0)
  // 「実物」の PC の名前へ Tab で進み、Enter → 下の段（詳細）に出る。焦点は行の名前に残る（一覧を順に見ていけるように）。上の段は「一覧」のまま
  // 行の名前がボタン（「選ぶ」の矢印は無い）。種類は印（読み上げの名前「機器」）
  const pcRow = listRegion('実物').getByRole('listitem').filter({ has: page.getByRole('img', { name: '機器', exact: true }) }).filter({ hasText: /^\s*PC\s*$/ })
  const pcName = pcRow.getByRole('button', { name: '機器 PC', exact: true })
  await expect(listRegion('実物').getByRole('button', { name: /を選ぶ$/ })).toHaveCount(0)
  await tabUntil(page, pcName)
  await page.keyboard.press('Enter')
  await upperShown()
  await expect(panel.getByRole('region', { name: '詳細', exact: true }).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await expect(pcName).toBeFocused()
  await expect(box(page, '機器: PC')).toHaveClass(/selected/)
  // 選んでいる行の名前に aria-current="true"。もう一度押しても、選んだまま
  await expect(pcName).toHaveAttribute('aria-current', 'true')
  await pcName.click()
  await expect(pcName).toHaveAttribute('aria-current', 'true')
  await expect(box(page, '機器: PC')).toHaveClass(/selected/)

  // 一覧のまま Tab で、線に描くケーブルの行の名前へ進み、線を選ぶ（焦点は行の名前に残り、詳細に線が出る）
  const lineButton = listRegion('実物').getByRole('button', { name: 'ケーブル HDMI ケーブル（2 m）', exact: true })
  await tabUntil(page, lineButton)
  await page.keyboard.press('Enter')
  await upperShown()
  await expect(chosen(page).getByRole('heading', { name: 'ケーブル HDMI ケーブル（2 m）' })).toBeVisible()
  await expect(lineButton).toBeFocused()
  await expect(lineButton).toHaveAttribute('aria-current', 'true')
  await expect(pcName).not.toHaveAttribute('aria-current')

  // 詳細の「外す（ケーブルは残す）」へ Tab で進み、Enter → 線が消える
  await tabUntil(page, chosen(page).getByRole('button', { name: '外す（ケーブルは残す）' }))
  await page.keyboard.press('Enter')
  await expect(lines(page)).toHaveCount(0)
  await expect(box(page, 'ケーブル: HDMI ケーブル')).toBeVisible()
  await expect.poll(async () => (await getGraph(page, placeId)).connections.length).toBe(0)
})

test('狭い画面：パネルは、下の帯の上に、下から出る。閉じているとき、図は上の帯と下の帯の間の全部。箱をタップすると開いて「詳細」。開いたまま、縮んだ枠の中の箱をタップできる。開いているタブをもう一度押すと閉じる', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '下から引き出す形だけ')
  await signIn(page)
  const [pcDef, monitorDef, tapDef] = await Promise.all([PC, MONITOR, TAP].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  // PC とモニターは上に並べ、タップは、ずっと下に置く（全体を収めると、PC とモニターは枠の上のほう。
  // パネルを引き出して枠が縮んでも、2 台とも枠の中に残る）
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 240, y: 0 })
  await addItem(page, placeId, { definition_id: tapDef.id, x: 0, y: 900 })
  const viewport = page.viewportSize()!
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await expect(boxes(page)).toHaveCount(3)
  await waitFitted(diagram(page))

  // 閉じている：中身は見えない。下の帯（高さ 56 px）は画面の下の端に。タブは下の帯の中（パネルの中には無い）。
  // 図の枠は、上の帯の下から、下の帯の上まで、画面の幅いっぱい
  await expectSheetClosed(page)
  // タブは「一覧」「詳細」の 2 つ（「足す」のタブは無い）。はじめは「一覧」（閉じた形）
  await expect(panelTabs(page).getByRole('tab')).toHaveText(['一覧', '詳細'])
  await expect(panelTab(page, '一覧')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('aside [role=tab]')).toHaveCount(0)
  const bb = await rect(bottomBar(page))
  near(bb.height, 56, '下の帯の高さ')
  near(bb.y + bb.height, viewport.height, '下の帯の下の端')
  const b = await rect(banner(page))
  const closed = await rect(diagram(page))
  near(closed.x, 0, '枠の左の端')
  near(closed.width, viewport.width, '枠の幅')
  near(closed.y, b.y + b.height, '枠の上の端は、帯の下の端')
  near(closed.y + closed.height, bb.y, '枠の下の端は、下の帯の上の端')
  expect(await noPageScroll(page)).toBe(true)

  // 箱をタップ → パネルが開き（上の帯と下の帯の間の 5 割）、「詳細」。枠はパネルの上に縮み、選んだ箱は枠の中で押せる
  const monitor = box(page, '機器: モニター')
  await centerIn(diagram(page), monitor.getByText('モニター', { exact: true }))
  await monitor.getByText('モニター', { exact: true }).tap()
  await expect(chosen(page).getByRole('heading', { name: '機器 モニター' })).toBeVisible()
  await expect(closer(page)).toBeVisible()
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-expanded', 'true')
  const between = bb.y - (b.y + b.height)
  await expect.poll(async () => (await rect(sidePanel(page))).height).toBeGreaterThan(between * 0.5 - 2)
  const opened = await rect(sidePanel(page))
  near(opened.height, between * 0.5, '開いたパネルの高さ')
  near(opened.y + opened.height, bb.y, '開いたパネルの下の端は、下の帯の上の端')
  const shrunk = await rect(diagram(page))
  near(shrunk.y, closed.y, '枠の上の端は、変わらない')
  near(shrunk.y + shrunk.height, opened.y, '縮んだ枠の下の端は、パネルの上の端')
  // 図は、画面の高さの 3 分の 1 ほどは見えている
  expect(shrunk.height, '開いているときの図の高さ').toBeGreaterThan(viewport.height * 0.33)
  await centerIn(diagram(page), monitor)
  expect(await pressable(diagram(page), monitor)).toBe(true)
  expect(await noPageScroll(page)).toBe(true)

  // 図の上の道具（全体を収める）と、右下の「React Flow」は、パネルや下の帯に隠れず、押せる
  const fit = diagram(page).getByRole('button', { name: '全体を収める' })
  expect(await pressable(diagram(page), fit)).toBe(true)
  const attribution = diagram(page).locator('.react-flow__attribution')
  expect(await pressable(diagram(page), attribution)).toBe(true)

  // 開いたまま、縮んだ枠の中のもう 1 つの箱（PC）をタップ → 「詳細」が PC に替わる。パネルは開いたまま
  const pcTitle = box(page, '機器: PC').getByText('PC', { exact: true })
  await centerIn(diagram(page), pcTitle)
  await pcTitle.tap()
  await expect(chosen(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await expect(closer(page)).toBeVisible()
  expect(await noPageScroll(page)).toBe(true)

  // 開いているタブ（「詳細」）をもう一度押す → 閉じて、図が広がる（選んだタブは保つ）
  await panelTab(page, '詳細').tap()
  await expectSheetClosed(page)
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => (await rect(diagram(page))).height).toBeGreaterThan(shrunk.height + 100)
  near((await rect(diagram(page))).y + (await rect(diagram(page))).height, bb.y, '広がった枠の下の端は、下の帯の上の端')

  // 「一覧」を開き、モニターの名前を押す →「詳細」に切り替わり、モニターが出て、見出しに焦点。名前のボタンは 44 px 以上
  await panelTab(page, '一覧').tap()
  const monitorName = sidePanel(page).getByRole('region', { name: '実物', exact: true }).getByRole('button', { name: '機器 モニター', exact: true })
  expect((await rect(monitorName)).height).toBeGreaterThanOrEqual(44)
  await monitorName.tap()
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
  await expect(chosen(page).getByRole('heading', { name: '機器 モニター' })).toBeFocused()
  await expect(box(page, '機器: モニター')).toHaveClass(/selected/)

  // 下の帯のタブは、← → で移れる（焦点とタブが移り、開いたまま）
  await panelTab(page, '詳細').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(panelTab(page, '一覧')).toBeFocused()
  await expect(panelTab(page, '一覧')).toHaveAttribute('aria-selected', 'true')
  await expect(panelTab(page, '一覧')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(panelTab(page, '詳細')).toBeFocused()
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
})

test('幅 360：下の帯の 4 つ（結線図、配置図、一覧、詳細）が 1 行に収まり、どれも 44 px 以上。文字は切れない', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '下の帯だけ')
  await page.setViewportSize({ width: 360, height: 740 })
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))
  const items = [viewLink(page, '結線図'), viewLink(page, '配置図'), ...['一覧', '詳細'].map((n) => panelTab(page, n))]
  // 「管理」と「足す」のタブは無い（管理は帯のメニューから、モーダルで開く。足すのは一覧の上の入力）
  await expect(panelTab(page, '管理')).toHaveCount(0)
  await expect(panelTab(page, '足す')).toHaveCount(0)
  const bb = await rect(bottomBar(page))
  // 帯は横に流れない
  expect(await bottomBar(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  near(bb.width, 360, '下の帯の幅')
  let right = -1
  for (const item of items) {
    const r = await rect(item)
    expect(r.width, '押せる幅').toBeGreaterThanOrEqual(44)
    expect(r.height, '押せる高さ').toBeGreaterThanOrEqual(44)
    // 1 行（上の端がそろう）。左から順に並ぶ
    near(r.y, bb.y + 1, '上の端')
    expect(r.x).toBeGreaterThan(right - 1)
    right = r.x + r.width
    // 文字が切れない（文字の幅が、項目の幅に収まる）
    expect(await item.evaluate((el) => {
      const label = el.querySelector('span') as HTMLElement
      return label.scrollWidth <= label.clientWidth + 0.5 && label.getBoundingClientRect().right <= el.getBoundingClientRect().right
    })).toBe(true)
  }
  expect(right).toBeLessThanOrEqual(360)
  expect(await noPageScroll(page)).toBe(true)
})

test('幅を 390 → 1280 → 390 と変えても、それぞれの幅のタブと、パネルの書きかけが保たれる', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '狭い幅から始める')
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))
  // 狭い幅：「一覧」の上の入力に書きかけ、タブを「詳細」に替える
  await openTab(page, '一覧')
  const input = addInput(page)
  await input.fill('書きかけ')
  await openTab(page, '詳細')
  await expect(input).toBeHidden()

  // 広い幅：下の帯もタブの並びも無い。上の段は「一覧」（見出し）、下の段は「詳細」。一覧の中身は作り直さず、書きかけが残っている
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(bottomBar(page)).toHaveCount(0)
  await expect(sidePanel(page).getByRole('tablist')).toHaveCount(0)
  await expect(sidePanel(page).getByRole('heading', { name: '一覧', level: 2, exact: true })).toBeVisible()
  await expect(sidePanel(page).getByRole('region', { name: '詳細', exact: true })).toBeVisible()
  await expect(addInput(page)).toBeVisible()
  await expect(addInput(page)).toHaveValue('書きかけ')

  // 狭い幅へ戻す：下の帯の「詳細」が開いたまま。「一覧」へ替えると、書きかけも残る
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(bottomBar(page)).toBeVisible()
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-expanded', 'true')
  await expect(sidePanel(page).getByRole('tabpanel', { name: '詳細', exact: true })).toBeVisible()
  await openTab(page, '一覧')
  await expect(addInput(page)).toHaveValue('書きかけ')
  // もう一度広い幅へ：上の段は「一覧」のまま
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(sidePanel(page).getByRole('region', { name: '一覧', exact: true })).toBeVisible()
  await expect(addInput(page)).toHaveValue('書きかけ')
})

// PC・モニター・電源タップ（PC の電源 → タップ、PC の HDMI 出力 → モニター）。3 台とも書斎に置く。部屋は書斎と居間。
// 結線図は「全体」（3 台）と「机」（PC とタップ）
async function prepareBoth(page: Page) {
  const [pcDef, monitorDef, tapDef] = await Promise.all([PC, MONITOR, TAP].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  const tap = await addItem(page, placeId, { definition_id: tapDef.id, x: 400, y: 250 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  expect((await connect(page, placeId, portOf(pc, '電源'), portOf(tap, 'AC 1'))).status).toBe(201)
  const desk = await createDiagram(page, placeId, '机')
  await addToDiagram(page, desk, [{ id: pc.item.id, x: 0, y: 0 }, { id: tap.item.id, x: 0, y: 250 }])
  const study = await createRoom(page, placeId, '書斎', 400, 300)
  const living = await createRoom(page, placeId, '居間', 400, 300)
  await placeItem(page, pc.item.id, { room_id: study, x_cm: 100, y_cm: 100 })
  await placeItem(page, monitor.item.id, { room_id: study, x_cm: 300, y_cm: 100 })
  await placeItem(page, tap.item.id, { room_id: study, x_cm: 100, y_cm: 250 })
  return { placeId, whole, desk, study, living }
}

test('結線図と配置図を行き来しても、帯と、絞り込み（?only=）と、パネルの開閉（広い画面）が保たれる', async ({ page, signIn }, testInfo) => {
  await signIn(page)
  const { placeId, whole, desk, study, living } = await prepareBoth(page)
  const wide = testInfo.project.name === 'desktop'
  const diagramLink = viewLink(page, '結線図')
  const planLink = viewLink(page, '配置図')
  const onlyPower = '\\?only=power$'
  // 帯：いま見ているほうのリンクに印。中身を選ぶメニューと、絞るメニュー（電源）
  const expectBar = async (current: 'diagram' | 'plan', name: string) => {
    await expect(current === 'diagram' ? diagramLink : planLink).toHaveAttribute('aria-current', 'page')
    await expect(current === 'diagram' ? planLink : diagramLink).not.toHaveAttribute('aria-current', 'page')
    await expect(barMenu(page, current === 'diagram' ? '結線図を選ぶ' : '部屋を選ぶ')).toHaveAccessibleName(`${current === 'diagram' ? '結線図を選ぶ' : '部屋を選ぶ'}：${name}`)
    await expect(barMenu(page, current === 'diagram' ? '部屋を選ぶ' : '結線図を選ぶ')).toHaveCount(0)
    await expect(barMenu(page, '種類で絞る')).toHaveAccessibleName('種類で絞る：電源（絞り込み中）')
    // 右の端にメニュー（☰）。場所の名前（見出しの中のボタン）は、どの幅でも帯に見えている（狭い画面では短く切る）
    await expect(banner(page).getByRole('button', { name: 'メニュー', exact: true })).toBeVisible()
    const placeName = await bar(page).getByRole('heading', { level: 1, name: '自宅' }).boundingBox()
    expect(placeName?.width ?? 0).toBeGreaterThan(wide ? 1 : 30)
    // 帯は横にはみ出さない（ページの道具も、ロゴとメニューを含む帯の全体も）。広い画面は 1 行。
    // 狭い画面は、上の帯と、その下の 1 行（図や部屋のメニュー）の 2 行
    const most = wide ? 50 : 100
    expect(await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= 50)).toBe(true)
    expect(await banner(page).evaluate((el, most) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= most, most)).toBe(true)
  }
  // パネルが閉じている（広い画面では、たたんである。狭い画面では、選んだタブが aria-expanded="false"）
  const expectClosed = async () => {
    if (wide) await expect(opener(page)).toBeVisible()
    else await expectSheetClosed(page)
    await expect(closer(page)).toHaveCount(0)
  }

  await page.goto(`/places/${placeId}/diagrams/${desk}`)
  await waitFitted(diagram(page))
  // 広い画面では、たたむ（狭い画面は、閉じた形で始まる）
  if (wide) await closer(page).click()
  await expectClosed()
  await pickFromBar(page, '種類で絞る', '電源')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${desk}${onlyPower}`))
  await expectBar('diagram', '机')

  // 帯の「配置図」→ 最初の部屋（書斎）。絞り込みも、閉じたパネルも、そのまま
  await planLink.click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${study}${onlyPower}`))
  await waitFitted(plan(page))
  await expectBar('plan', '書斎')
  await expectClosed()

  // 部屋のメニューで居間へ → 絞り込みは、そのまま
  await pickFromBar(page, '部屋を選ぶ', '居間')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${living}${onlyPower}`))
  await expectBar('plan', '居間')
  await expectClosed()

  // 帯の「結線図」→ 最初の図（全体）。結線図のメニューで「机」へ。どちらも絞り込みは、そのまま
  await diagramLink.click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}${onlyPower}`))
  await waitFitted(diagram(page))
  await expectBar('diagram', '全体')
  await expectClosed()
  await expect(lines(page)).toHaveCount(1)
  await pickFromBar(page, '結線図を選ぶ', '机')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${desk}${onlyPower}`))
  await expectBar('diagram', '机')
  await expectClosed()

  if (wide) {
    // 広い画面：開いて、配置図へ移る → 開いたまま
    await opener(page).click()
    await expect(closer(page)).toBeVisible()
    await planLink.click()
    await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${study}${onlyPower}`))
    await waitFitted(plan(page))
    await expect(closer(page)).toBeVisible()
  } else {
    await planLink.click()
    await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${study}${onlyPower}`))
    await waitFitted(plan(page))
  }

  // 配置図で PC を選び、「結線図で見る」→ 最初の図へ。絞り込みは、そのまま（広い画面では、パネルも開いたまま）
  await closeSheet(page)
  const pcBox = plan(page).getByRole('group', { name: '実物: PC', exact: true })
  await centerIn(plan(page), pcBox)
  await pcBox.click()
  await expect(chosen(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
  await chosen(page).getByRole('link', { name: '結線図で見る' }).click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}${onlyPower}`))
  await waitFitted(diagram(page))
  await expectBar('diagram', '全体')
  if (wide) await expect(closer(page)).toBeVisible()
})

test('狭い画面：パネルを引き出しても、結線図と配置図を行き来すると、移った先は閉じた形で始まる（図や部屋をメニューで切り替えても、開閉はそのまま）', async ({ page, signIn }, testInfo) => {
  // 幅 768 px 未満では、図の画面を開くたびに閉じた形で始め、開閉を覚えない（区切り 7 の Task 3 の判断。設計書 5.12）。
  // 移った先の図を、まず画面いっぱいに見せるため。広い画面では、開閉を覚えて引き継ぐ（上のテスト）
  test.skip(testInfo.project.name !== 'mobile', '下から引き出す形だけ')
  await signIn(page)
  const { placeId, whole, desk, study, living } = await prepareBoth(page)
  const diagramLink = viewLink(page, '結線図')
  const planLink = viewLink(page, '配置図')
  const expectClosed = async () => {
    await expectSheetClosed(page)
    await expect(closer(page)).toHaveCount(0)
  }
  const pull = async () => {
    await openTab(page, '一覧')
    await expect(closer(page)).toBeVisible()
  }

  await page.goto(`/places/${placeId}/diagrams/${desk}`)
  await waitFitted(diagram(page))
  await expectClosed()
  // 場所の名前は、狭い画面でも帯に見えている（全体のメニューは無くなり、名前は帯のボタンで読む）
  await expect(placeButton(page)).toBeVisible()
  await expect(placeButton(page)).toHaveAccessibleName('自宅')
  await expect(bar(page).getByRole('button', { name: 'メニュー', exact: true })).toHaveCount(0)

  // 結線図で引き出す → メニューで別の図へ：引き出したまま
  await pull()
  await pickFromBar(page, '結線図を選ぶ', '全体')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}$`))
  await expect(closer(page)).toBeVisible()

  // 帯の「配置図」→ 閉じた形で始まる
  await planLink.click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${study}$`))
  await waitFitted(plan(page))
  await expectClosed()

  // 配置図で引き出す → メニューで別の部屋へ：引き出したまま
  await pull()
  await pickFromBar(page, '部屋を選ぶ', '居間')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan/${living}$`))
  await expect(closer(page)).toBeVisible()

  // 帯の「結線図」→ 閉じた形で始まる
  await diagramLink.click()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${whole}$`))
  await waitFitted(diagram(page))
  await expectClosed()
})

// 点（要素の真ん中）で押したときに反応するものが、dialog の中か（モーダルが、下の帯の上に出ている）
async function coveredByDialog(page: Page, under: Locator): Promise<boolean> {
  const r = await rect(under)
  return page.evaluate(
    ({ x, y }) => {
      const hit = document.elementFromPoint(x, y)
      return hit !== null && hit.closest('[role="dialog"]') !== null
    },
    { x: r.x + r.width / 2, y: r.y + r.height / 2 },
  )
}

test('幅 390：線を引くと、つないだ線が「詳細」に出る（下の帯の「詳細」が開く）。定義のフォームを開いて保存する（モーダルは画面いっぱいで、下の帯の上）。場所を切り替える', async ({ page, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '下の帯だけ')
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '居間')
  const whole = await firstDiagram(page, placeId)
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await addItem(page, placeId, { definition_id: monitorDef.id, x: 300, y: 0 })
  const viewport = page.viewportSize()!
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await expect(boxes(page)).toHaveCount(2)
  await waitFitted(diagram(page))
  await expectSheetClosed(page)

  // 端子を順にタップして線を引く → つないだ線が「詳細」に出る。下の帯の「詳細」が開いた印
  await freePort(box(page, '機器: PC'), 'HDMI 出力').tap()
  await freePort(box(page, '機器: モニター'), 'HDMI 入力').tap()
  await expect(chosen(page).getByRole('heading', { name: /^ケーブル / })).toBeVisible()
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-expanded', 'true')

  // メニューの「定義」→ 定義のモーダル（画面いっぱい。下の帯は後ろ）→「新しく登録する」→ フォームのモーダル。
  // 画面いっぱいで、下の帯はモーダルの後ろ（押しても、モーダルに当たる）
  const section = await openDefinitions(page)
  const defs = await rect(defsDialog(page))
  near(defs.x, 0, '定義のモーダルの左の端')
  near(defs.width, viewport.width, '定義のモーダルの幅')
  expect(await coveredByDialog(page, bottomBar(page))).toBe(true)
  await section.getByRole('button', { name: '新しく登録する' }).click()
  const form = dialog(page, '定義を登録')
  await expect(form).toBeVisible()
  const f = await rect(form)
  near(f.x, 0, 'モーダルの左の端')
  near(f.width, viewport.width, 'モーダルの幅')
  expect(f.height).toBeGreaterThanOrEqual(viewport.height - 1)
  expect(await coveredByDialog(page, bottomBar(page))).toBe(true)
  await form.getByRole('radio', { name: '機器' }).check()
  await form.getByLabel('製品名').fill('スマホの帯の機器')
  await form.getByRole('button', { name: 'ポートを足す' }).click()
  await form.getByLabel('ポート 1 の表示名').fill('HDMI 1')
  await form.getByLabel('ポート 1 の形').selectOption({ label: 'HDMI' })
  await form.getByLabel('ポート 1 のオスとメス').selectOption({ label: 'メス' })
  await form.getByRole('button', { name: '登録する' }).click()
  const shown = dialog(page, 'スマホの帯の機器')
  await expect(shown).toBeVisible()
  await shown.getByRole('button', { name: '閉じる' }).click()
  // 閉じると、定義のモーダルに戻り、登録した定義が一覧に出る。もう 1 度閉じると、パネルは「詳細」が開いたまま
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(defSection(page).getByRole('link', { name: 'スマホの帯の機器', exact: true })).toBeVisible()
  await defsDialog(page).getByRole('button', { name: '閉じる' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-selected', 'true')
  await expect(panelTab(page, '詳細')).toHaveAttribute('aria-expanded', 'true')

  // 場所のモーダル（画面いっぱい。下の帯は後ろ）で、ほかの場所（自宅）へ切り替える → 自宅の結線図。下の帯は残り、パネルは閉じた形
  const modal = await openPlacesModal(page)
  expect(await coveredByDialog(page, bottomBar(page))).toBe(true)
  await modal.getByRole('listitem').filter({ has: page.getByRole('button', { name: '自宅', exact: true }) }).getByRole('button', { name: '自宅', exact: true }).click()
  await expect(placesDialog(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: '自宅' })).toBeVisible()
  await expect(page).not.toHaveURL(new RegExp(`/places/${placeId}/`))
  await expect(bottomBar(page)).toBeVisible()
  await expect(viewLink(page, '結線図')).toHaveAttribute('aria-current', 'page')
  await expectSheetClosed(page)
})

test('一覧は、場所の実物の全部。この図に無い実物は薄い行で、選ぶと詳細に出て、行から載せられる。並べ替えは、読み込み直しても同じ', async ({ page, signIn }) => {
  await signIn(page)
  const [pcDef, monitorDef, cableDef] = await Promise.all([PC, MONITOR, HDMI_CABLE].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '自宅')
  const whole = await firstDiagram(page, placeId)
  const desk = await createDiagram(page, placeId, '机')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 500, y: 0 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'), { definition_id: cableDef.id, x: 250, y: 0 })).status).toBe(201)
  // 「机」にだけある、予備のモニター
  await addItem(page, placeId, { definition_id: monitorDef.id, name: '予備のモニター', x: 0, y: 0, diagram_id: desk })
  await page.goto(`/places/${placeId}/diagrams/${whole}`)
  await waitFitted(diagram(page))
  await openTab(page, '一覧')
  const list = sidePanel(page).getByRole('region', { name: '実物', exact: true })
  const names = list.locator('li .list-name')

  // 名前の順（はじめ）。この図に無い実物も、同じ並びに混ぜる
  await expect(names).toHaveText(['HDMI ケーブル（2 m）', 'PC', 'モニター', '予備のモニター'])
  const spare = list.getByRole('listitem').filter({ hasText: '予備のモニター' })
  await expect(spare).toHaveClass(/is-off/)
  await expect(spare).toContainText('この図に無い')

  // 薄い行を選ぶ → 行に印。詳細に、その実物（この図に載せる）。図の箱は、どれも選ばれない
  const narrow = page.viewportSize()!.width < 768
  await spare.getByRole('button', { name: /^機器 予備のモニター/ }).click()
  // 広い画面では、一覧が見えたまま（狭い画面では「詳細」のタブに替わるので、後で確かめる）
  if (!narrow) await expect(spare.getByRole('button', { name: /^機器 予備のモニター/ })).toHaveAttribute('aria-current', 'true')
  const chosen = sidePanel(page).getByRole('region', { name: '選んだもの' })
  await expect(chosen.getByRole('heading', { name: '機器 予備のモニター' })).toBeVisible()
  await expect(diagram(page).locator('.react-flow__node.selected')).toHaveCount(0)
  // 詳細の「この図に載せる」→ 箱が現れ、選ばれたまま
  await chosen.getByRole('button', { name: 'この図に載せる' }).click()
  await expect(box(page, '機器: 予備のモニター')).toHaveClass(/selected/)
  await expect(chosen.getByRole('button', { name: 'この図から外す' })).toBeVisible()
  if (narrow) await openTab(page, '一覧')
  await expect(spare).not.toHaveClass(/is-off/)
  await expect(spare.getByRole('button', { name: '機器 予備のモニター', exact: true })).toHaveAttribute('aria-current', 'true')

  // 種類の順に替えて、読み込み直しても、種類の順のまま
  await list.getByRole('radio', { name: '種類' }).click()
  await expect(names).toHaveText(['PC', 'モニター', '予備のモニター', 'HDMI ケーブル（2 m）'])
  await page.reload()
  await waitFitted(diagram(page))
  await openTab(page, '一覧')
  await expect(list.getByRole('radio', { name: '種類' })).toHaveAttribute('aria-checked', 'true')
  await expect(names).toHaveText(['PC', 'モニター', '予備のモニター', 'HDMI ケーブル（2 m）'])
})
