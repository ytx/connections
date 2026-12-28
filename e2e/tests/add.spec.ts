import type { Page } from '@playwright/test'
import { test, expect, createDefinition, createPlace, firstDiagram, getGraph, HEADERS, publishByAdmin } from './fixtures'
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
