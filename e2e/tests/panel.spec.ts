import type { Locator, Page } from '@playwright/test'
import { test, expect, addItem, addToDiagram, connect, createDefinition, createDiagram, createPlace, createRoom, firstDiagram, getGraph, placeItem, portOf, type DefinitionOver } from './fixtures'
import {
  bar,
  barMenu,
  box,
  boxes,
  centerIn,
  closeSheet,
  diagram,
  line,
  lines,
  noPageScroll,
  openTab,
  pickFromBar,
  pressable,
  sidePanel,
  tabUntil,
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
    const b = await rect(bar(page))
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

  // たたむ → 枠が画面の幅いっぱいに広がる。覚える（cx.panel）
  await closer(page).click()
  await expect(opener(page)).toBeVisible()
  await expect(sidePanel(page).getByRole('tab')).toHaveCount(0)
  await expect.poll(async () => (await rect(diagram(page))).width).toBeGreaterThan(open.width)
  await fills(diagram(page), 0)
  expect(await page.evaluate(() => localStorage.getItem('cx.panel'))).toBe('closed')

  // 読み込み直しても、たたんだまま
  await page.reload()
  await waitFitted(diagram(page))
  await expect(opener(page)).toBeVisible()
  await fills(diagram(page), 0)

  // 配置図へ移っても、たたんだまま。枠は、同じく残りの全部
  await bar(page).getByRole('link', { name: '配置図', exact: true }).click()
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

test('広い画面：キーボードだけで、タブを移り、「一覧」から実物と線を選び（「選択」の見出しへ移る）、「選択」で線を外す', async ({ page, signIn }, testInfo) => {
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
  const tab = (name: string) => panel.getByRole('tab', { name, exact: true })
  const listRegion = (name: string) => panel.getByRole('region', { name, exact: true })

  // ページの先頭から Tab で「選択」のタブへ入り、→ で「一覧」へ（フォーカスとタブが移る）
  await expect(tab('選択')).not.toBeFocused()
  await tabUntil(page, tab('選択'))
  await page.keyboard.press('ArrowRight')
  await expect(tab('一覧')).toBeFocused()
  await expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('heading', { name: '実物と結線' })).toBeVisible()

  // 「実物」の PC の「選ぶ」へ Tab で進み、Enter → 「選択」に切り替わり、見出しにフォーカス
  const pcRow = listRegion('実物').getByRole('listitem').filter({ hasText: 'PC（機器）' })
  await tabUntil(page, pcRow.getByRole('button', { name: '選ぶ' }))
  await page.keyboard.press('Enter')
  await expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
  await expect(chosen(page).getByRole('heading', { name: '機器: PC' })).toBeFocused()
  await expect(box(page, '機器: PC')).toHaveClass(/selected/)

  // Shift+Tab でタブへ戻り、→ で「一覧」へ。線の行の「選ぶ」で、線を選ぶ（見出しにフォーカス）
  await tabUntil(page, tab('選択'), { back: true })
  await page.keyboard.press('ArrowRight')
  await expect(tab('一覧')).toBeFocused()
  const lineRow = listRegion('結線').getByRole('listitem').first()
  await tabUntil(page, lineRow.getByRole('button', { name: '選ぶ' }))
  await page.keyboard.press('Enter')
  await expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
  await expect(chosen(page).getByRole('heading', { name: 'ケーブル: HDMI ケーブル（2 m）' })).toBeFocused()

  // 「選択」の「外す（ケーブルは残す）」へ Tab で進み、Enter → 線が消える
  await tabUntil(page, chosen(page).getByRole('button', { name: '外す（ケーブルは残す）' }))
  await page.keyboard.press('Enter')
  await expect(lines(page)).toHaveCount(0)
  await expect(box(page, 'ケーブル: HDMI ケーブル')).toBeVisible()
  await expect.poll(async () => (await getGraph(page, placeId)).connections.length).toBe(0)
})

test('狭い画面：パネルは下から引き出す。閉じているとき、図は画面いっぱい。箱をタップすると開いて「選択」。開いたまま、縮んだ枠の中の箱をタップできる', async ({ page, signIn }, testInfo) => {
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

  // 閉じている：下にタブの帯（高さ 48 px）だけ。図の枠は、上の帯の下から、タブの帯の上まで、画面の幅いっぱい
  await expect(opener(page)).toBeVisible()
  await expect(sidePanel(page).getByRole('tab', { name: '選択' })).toBeVisible()
  await expect(sidePanel(page).getByRole('tabpanel')).toHaveCount(0)
  const p = await rect(sidePanel(page))
  near(p.height, 48, '閉じたパネルの高さ')
  near(p.y + p.height, viewport.height, '閉じたパネルの下の端')
  const b = await rect(bar(page))
  const closed = await rect(diagram(page))
  near(closed.x, 0, '枠の左の端')
  near(closed.width, viewport.width, '枠の幅')
  near(closed.y, b.y + b.height, '枠の上の端は、帯の下の端')
  near(closed.y + closed.height, p.y, '枠の下の端は、パネルの上の端')
  expect(await noPageScroll(page)).toBe(true)

  // 箱をタップ → パネルが開き（画面の高さの 5 割）、「選択」。枠はパネルの上に縮み、選んだ箱は枠の中で押せる
  const monitor = box(page, '機器: モニター')
  await centerIn(diagram(page), monitor.getByText('モニター', { exact: true }))
  await monitor.getByText('モニター', { exact: true }).tap()
  await expect(chosen(page).getByRole('heading', { name: '機器: モニター' })).toBeVisible()
  await expect(closer(page)).toBeVisible()
  await expect(sidePanel(page).getByRole('tab', { name: '選択' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => (await rect(sidePanel(page))).height).toBeGreaterThan(viewport.height * 0.5 - 2)
  const opened = await rect(sidePanel(page))
  near(opened.height, viewport.height * 0.5, '開いたパネルの高さ')
  const shrunk = await rect(diagram(page))
  near(shrunk.y, closed.y, '枠の上の端は、変わらない')
  near(shrunk.y + shrunk.height, opened.y, '縮んだ枠の下の端は、パネルの上の端')
  await centerIn(diagram(page), monitor)
  expect(await pressable(diagram(page), monitor)).toBe(true)
  expect(await noPageScroll(page)).toBe(true)

  // 開いたまま、縮んだ枠の中のもう 1 つの箱（PC）をタップ → 「選択」が PC に替わる。パネルは開いたまま
  const pcTitle = box(page, '機器: PC').getByText('PC', { exact: true })
  await centerIn(diagram(page), pcTitle)
  await pcTitle.tap()
  await expect(chosen(page).getByRole('heading', { name: '機器: PC' })).toBeVisible()
  await expect(closer(page)).toBeVisible()
  expect(await noPageScroll(page)).toBe(true)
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
  const diagramLink = bar(page).getByRole('link', { name: '結線図', exact: true })
  const planLink = bar(page).getByRole('link', { name: '配置図', exact: true })
  const onlyPower = '\\?only=power$'
  // 帯：いま見ているほうのリンクに印。中身を選ぶメニューと、絞るメニュー（電源）
  const expectBar = async (current: 'diagram' | 'plan', name: string) => {
    await expect(current === 'diagram' ? diagramLink : planLink).toHaveAttribute('aria-current', 'page')
    await expect(current === 'diagram' ? planLink : diagramLink).not.toHaveAttribute('aria-current', 'page')
    await expect(barMenu(page, current === 'diagram' ? '結線図を選ぶ' : '部屋を選ぶ')).toHaveAccessibleName(`${current === 'diagram' ? '結線図を選ぶ' : '部屋を選ぶ'}：${name}`)
    await expect(barMenu(page, current === 'diagram' ? '部屋を選ぶ' : '結線図を選ぶ')).toHaveCount(0)
    await expect(barMenu(page, '種類で絞る')).toHaveAccessibleName('種類で絞る：電源')
    // 右の端に全体のメニュー。場所の名前（見出し）は、広い画面では帯に見えていて、狭い画面では帯に無い（読み上げには残る）
    await expect(bar(page).getByRole('button', { name: 'メニュー', exact: true })).toBeVisible()
    const placeName = await bar(page).getByRole('heading', { level: 1, name: '自宅' }).boundingBox()
    if (wide) expect(placeName?.width ?? 0).toBeGreaterThan(1)
    else expect(placeName?.width ?? 0).toBeLessThanOrEqual(1)
    // 帯は 1 行で、横にはみ出さない
    expect(await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= 50)).toBe(true)
  }
  // パネルが閉じている（広い画面では、たたんである）
  const expectClosed = async () => {
    await expect(opener(page)).toBeVisible()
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
  await expect(chosen(page).getByRole('heading', { name: '機器: PC' })).toBeVisible()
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
  const diagramLink = bar(page).getByRole('link', { name: '結線図', exact: true })
  const planLink = bar(page).getByRole('link', { name: '配置図', exact: true })
  const expectClosed = async () => {
    await expect(opener(page)).toBeVisible()
    await expect(closer(page)).toHaveCount(0)
  }
  const pull = async () => {
    await openTab(page, '一覧')
    await expect(closer(page)).toBeVisible()
  }

  await page.goto(`/places/${placeId}/diagrams/${desk}`)
  await waitFitted(diagram(page))
  await expectClosed()
  // 全体のメニューを開くと、一番上に場所の名前
  await bar(page).getByRole('button', { name: 'メニュー', exact: true }).click()
  const menuPlace = bar(page).locator('.global-menu-place')
  await expect(menuPlace).toHaveText('自宅')
  await expect(menuPlace).toBeVisible()
  expect(await menuPlace.evaluate((el) => el.parentElement?.firstElementChild === el)).toBe(true)
  await page.keyboard.press('Escape')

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
