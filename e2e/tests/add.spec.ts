import type { Page } from '@playwright/test'
import { test, expect, createDefinition, createPlace, createRoom, firstDiagram, getGraph, HEADERS, publishByAdmin } from './fixtures'
import { diagram, openTab, sidePanel, tabUntil, waitFitted } from './flow'

// 一覧の上の入力から、候補を選んで足す（設計書 5.17）。結線図の「一覧」のタブの、いちばん上の欄

// 2 つの幅が並行して動くので、言葉は、テストごと・幅ごとに違うものにする
const tagOf = (testInfo: { line: number; project: { name: string } }) => `qa${testInfo.line}${testInfo.project.name}`

const addInput = (page: Page) => sidePanel(page).getByRole('combobox', { name: '足す' })
const candidates = (page: Page) => sidePanel(page).getByRole('listbox', { name: '候補' })
const candidateGroup = (page: Page, name: string) => candidates(page).getByRole('group', { name, exact: true })
const itemNames = (page: Page) => sidePanel(page).getByRole('region', { name: '実物', exact: true }).locator('li .list-name')

// 場所を作って、その結線図の「一覧」を開く。場所の id を返す
async function openList(page: Page): Promise<number> {
  const placeId = await createPlace(page, '居間')
  await page.goto(`/places/${placeId}/diagrams/${await firstDiagram(page, placeId)}`)
  await openTab(page, '一覧')
  return placeId
}

test('言葉を打って、汎用の定義を選ぶと、一覧に実物が増え、この図に載る。入力は空に戻り、知らせが出る', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await openList(page)
  await expect(itemNames(page)).toHaveCount(0)
  await addInput(page).click()
  // 何も打っていないときも、汎用の定義が出る
  await expect(candidateGroup(page, '汎用').getByRole('option').first()).toBeVisible()
  await addInput(page).fill('HDMI ケーブル')
  const option = candidateGroup(page, '汎用').getByRole('option', { name: 'ケーブル HDMI ケーブル ポート 2', exact: true })
  await expect(option).toHaveCount(1)
  await option.click()
  await expect(itemNames(page)).toHaveCount(1)
  await expect(itemNames(page).first()).toContainText('HDMI ケーブル')
  await expect(addInput(page)).toHaveValue('')
  await expect(addInput(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(sidePanel(page).getByRole('status').filter({ hasText: 'を足しました' })).toHaveText('HDMI ケーブル を足しました')
  await expect(addInput(page)).toBeFocused()
  // この図に載っている。選ばれてはいない
  await waitFitted(diagram(page))
  const graph = await getGraph(page, placeId)
  expect(graph.items).toHaveLength(1)
  await expect(diagram(page).locator('.react-flow__node')).toHaveCount(1)
  await expect(diagram(page).locator('.react-flow__node.selected')).toHaveCount(0)
})

test('ほかの人の公開中の定義を選ぶと、実物が増え、自分の定義に写しができる。2 回目は、同じ写しを使う', async ({ page, signIn, other, admin }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  await other.signIn()
  await admin.signIn()
  const theirs = await createDefinition(other.page, { maker: 'ほか', model: tag, name: '公開の機器' })
  await publishByAdmin(other.page, admin.page, theirs.id)
  const placeId = await openList(page)

  for (let n = 1; n <= 2; n++) {
    await addInput(page).fill(tag)
    const option = candidateGroup(page, 'みんなの定義').getByRole('option', { name: new RegExp(`ほか ${tag} 公開の機器`) })
    await option.click()
    await expect(itemNames(page)).toHaveCount(n)
  }
  const graph = await getGraph(page, placeId)
  expect(graph.items).toHaveLength(2)
  const mine = (await (await page.request.get('/api/definitions', { headers: HEADERS })).json()).definitions as { id: number; source: { id: number } | null }[]
  const copies = mine.filter((d) => d.source?.id === theirs.id)
  expect(copies).toHaveLength(1)
  expect(graph.items.every((i) => i.definition_id === copies[0].id)).toBe(true)
})

test('キーボードだけで足す：Tab で入力へ、打って、下で候補へ、Enter で選ぶ。Esc は候補を閉じるだけ', async ({ page, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  await createDefinition(page, { maker: '自分', model: tag, name: 'キーボードの機器' })
  await openList(page)
  await tabUntil(page, addInput(page), { max: 40 })
  await page.keyboard.type(tag)
  const option = candidateGroup(page, '自分の定義').getByRole('option', { name: new RegExp(`自分 ${tag} キーボードの機器`) })
  await expect(option).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(addInput(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(addInput(page)).toBeFocused()
  await expect(addInput(page)).toHaveValue(tag)
  await page.keyboard.press('ArrowDown')
  await expect(addInput(page)).toHaveAttribute('aria-activedescendant', (await option.getAttribute('id'))!)
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(itemNames(page)).toHaveCount(1)
  await expect(itemNames(page).first()).toHaveText(`自分 ${tag} キーボードの機器`)
  await expect(addInput(page)).toBeFocused()
})

test('候補を車輪で送っても、開いたまま。下の方の行を選べる', async ({ page, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  // 自分の定義を多めに作って、何も打っていないときの候補が、入れ物の中で送れるようにする
  for (let i = 1; i <= 12; i++) await createDefinition(page, { maker: '自分', model: tag, name: `機器 ${String(i).padStart(2, '0')}` })
  await openList(page)
  await addInput(page).click()
  const last = candidateGroup(page, '自分の定義').getByRole('option').last()
  await expect(last).toBeVisible()
  const list = candidates(page)
  // 候補の入れ物は、送れる（中身が、見えている高さより高い）
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  const box = (await list.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 2000)
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(addInput(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(addInput(page)).toBeFocused()
  // 送った先の行（汎用の群の最後）を選ぶ
  const lowest = candidateGroup(page, '汎用').getByRole('option').last()
  await lowest.scrollIntoViewIfNeeded()
  const title = (await lowest.locator('.add-box-title').textContent())!
  await lowest.click()
  await expect(itemNames(page)).toHaveCount(1)
  await expect(itemNames(page).first()).toContainText(title)
})

test('配置図：ケーブルの行は選べず、理由が出る。機器を選ぶと、いまの部屋に置かれる', async ({ page, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  await createDefinition(page, { maker: '自分', model: tag, name: '置く機器' })
  const placeId = await createPlace(page, '居間')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await page.goto(`/places/${placeId}/plan/${roomId}`)
  await openTab(page, '一覧')
  await addInput(page).fill('HDMI ケーブル')
  const cable = candidateGroup(page, '汎用').getByRole('option', { name: /^ケーブル HDMI ケーブル ポート 2/ })
  await expect(cable).toHaveAttribute('aria-disabled', 'true')
  await expect(cable).toContainText('ケーブルは、部屋には置けません')
  // aria-disabled の行は、Playwright が押せる状態を待ち続けるので、確かめを外して押す
  await cable.click({ force: true })
  await expect(addInput(page)).toHaveValue('HDMI ケーブル')
  expect((await getGraph(page, placeId)).items).toHaveLength(0)

  await addInput(page).fill(tag)
  await candidateGroup(page, '自分の定義').getByRole('option', { name: new RegExp(`自分 ${tag} 置く機器`) }).click()
  await expect(itemNames(page)).toHaveCount(1)
  await expect(addInput(page)).toHaveValue('')
  const items = (await getGraph(page, placeId)).items
  expect(items).toHaveLength(1)
  expect(items[0].room_id).toBe(roomId)
})

// 「○○ を足しました」が読み上げの領域に入った時点で、モーダル（とその inert）が残っていたかを記録する。
// 開いている間の #root は inert で、その中の書き替えは読み上げられないため、閉じ終えてから入ることを確かめる
async function watchPlacedNotice(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { placedSeen?: { dialog: boolean; inert: boolean } }
    const observer = new MutationObserver(() => {
      if (w.placedSeen) return
      const filled = [...document.querySelectorAll('[role="status"]')].some((el) => el.textContent?.includes('を足しました'))
      if (!filled) return
      w.placedSeen = { dialog: document.querySelector('[role="dialog"]') !== null, inert: document.getElementById('root')?.hasAttribute('inert') ?? false }
      observer.disconnect()
    })
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
  })
}
const placedSeen = (page: Page) => page.evaluate(() => (window as unknown as { placedSeen?: unknown }).placedSeen)

test('候補に無いものは「自分で作る」：登録のモーダルが製品名を入れて開き、「保存して置く」で、定義と実物ができる。Claude の行は出ない（手元に API キーが無い）', async ({ page, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  const placeId = await openList(page)
  await addInput(page).fill(tag)
  const self = candidates(page).getByRole('option', { name: `『${tag}』の定義を、自分で作る`, exact: true })
  await expect(self).toBeVisible()
  await expect(candidates(page).getByRole('option', { name: /Claude に作ってもらう/ })).toHaveCount(0)
  await expect(sidePanel(page).getByText('Anthropic の Claude に送ります', { exact: false })).toHaveCount(0)
  await self.click()
  const dialog = page.getByRole('dialog', { name: '定義を登録' })
  await expect(dialog.getByLabel('製品名')).toHaveValue(tag)
  await watchPlacedNotice(page)
  await dialog.getByRole('button', { name: '保存して置く' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(itemNames(page)).toHaveCount(1)
  await expect(itemNames(page).first()).toHaveText(tag)
  await expect(sidePanel(page).getByRole('status').filter({ hasText: 'を足しました' })).toHaveText(`${tag} を足しました`)
  // 知らせが入った時点で、モーダルは無く、#root は inert でない
  expect(await placedSeen(page)).toEqual({ dialog: false, inert: false })
  await expect(addInput(page)).toHaveValue('')
  const mine = (await (await page.request.get('/api/definitions', { headers: HEADERS })).json()).definitions as { id: number; name: string }[]
  const made = mine.filter((d) => d.name === tag)
  expect(made).toHaveLength(1)
  const graph = await getGraph(page, placeId)
  expect(graph.items.map((i) => i.definition_id)).toEqual([made[0].id])
  await waitFitted(diagram(page))
  await expect(diagram(page).locator('.react-flow__node')).toHaveCount(1)
})

// Claude の答えは、応答を書き換えて作る（本物の Claude の API は呼ばない）。/api/me に draft_ai を足し、下書きの API の答えを差し替える
async function fakeDraft(page: Page, draft: unknown) {
  await page.route('**/api/me', async (route) => {
    const res = await route.fetch()
    const body = await res.json()
    if (body.user) body.user.draft_ai = true
    await route.fulfill({ response: res, json: body })
  })
  const sent: unknown[] = []
  await page.route('**/api/definitions/draft', async (route) => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { draft } })
  })
  return sent
}

test('「Claude に作ってもらう」（答えは差し替え）：下書きの入った登録のモーダルが、知らせつきで開き、「保存して置く」で実物ができる', async ({ page, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  const sent = await fakeDraft(page, {
    kind: 'device',
    maker: '見本',
    model: tag,
    name: 'USB-C ハブ',
    ports: [
      { label: '入力', shape: 'usb-c', gender: 'female', direction: 'in', standard: 'USB 3.2 Gen 1' },
      { label: '', shape: 'hdmi', gender: 'female', direction: 'out', standard: '' },
    ],
  })
  const placeId = await openList(page)
  await addInput(page).fill(tag)
  await expect(sidePanel(page).getByText('Claude に作ってもらうときは、入力した文を、Anthropic の Claude に送ります')).toBeVisible()
  await candidates(page).getByRole('option', { name: `『${tag}』の定義を、Claude に作ってもらう`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '定義を登録' })
  await expect(dialog.getByText('Claude が作った下書きです。ポートの数と規格を、確かめてください')).toBeVisible()
  expect(sent).toEqual([{ text: tag }])
  await expect(dialog.getByLabel('型番')).toHaveValue(tag)
  await expect(dialog.getByLabel('製品名')).toHaveValue('USB-C ハブ')
  await expect(dialog.getByLabel('ポート 1 の向き')).toHaveValue('in')
  await expect(dialog.getByLabel('ポート 2 の向き')).toHaveValue('out')
  await expect(dialog).toHaveAccessibleDescription('Claude が作った下書きです。ポートの数と規格を、確かめてください')
  await watchPlacedNotice(page)
  await dialog.getByRole('button', { name: '保存して置く' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(itemNames(page)).toHaveCount(1)
  await expect(sidePanel(page).getByRole('status').filter({ hasText: 'を足しました' })).toHaveText(`見本 ${tag} USB-C ハブ を足しました`)
  expect(await placedSeen(page)).toEqual({ dialog: false, inert: false })
  // 実物は、作った定義のもの
  const mine = (await (await page.request.get('/api/definitions', { headers: HEADERS })).json()).definitions as { id: number; model: string }[]
  const made = mine.filter((d) => d.model === tag)
  expect(made).toHaveLength(1)
  const graph = await getGraph(page, placeId)
  expect(graph.items.map((i) => i.definition_id)).toEqual([made[0].id])
})

test('配置図で、ケーブルの定義を作った：保存だけして、定義の画面で、置けない理由を出す', async ({ page, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  await signIn(page)
  const placeId = await createPlace(page, '居間')
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await page.goto(`/places/${placeId}/plan/${roomId}`)
  await openTab(page, '一覧')
  await addInput(page).fill(tag)
  await candidates(page).getByRole('option', { name: `『${tag}』の定義を、自分で作る`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '定義を登録' })
  await dialog.getByRole('radio', { name: 'ケーブル' }).check()
  await dialog.getByRole('button', { name: '保存して置く' }).click()
  const view = page.getByRole('dialog', { name: tag })
  await expect(view.getByRole('alert')).toHaveText('定義を保存しました。ケーブルは、部屋には置けません')
  expect((await getGraph(page, placeId)).items).toHaveLength(0)
  const mine = (await (await page.request.get('/api/definitions', { headers: HEADERS })).json()).definitions as { name: string; kind: string }[]
  expect(mine.filter((d) => d.name === tag && d.kind === 'cable')).toHaveLength(1)
})
