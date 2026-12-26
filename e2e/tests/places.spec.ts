import type { Page } from '@playwright/test'
import { test, expect, addItem, createDefinition, createPlace, HEADERS } from './fixtures'
import { barMenu, openPlacesModal, placesDialog } from './flow'

const EMPTY = '場所を作ると、機器を置いて、つなげます'

// 場所のモーダル（仮に、場所の一覧を入れてある）の行（名前のリンクを含むもの）
const row = (page: Page, name: string) =>
  placesDialog(page).getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) })

test('場所を作り、結線図へ進み、一覧に戻る', async ({ page, signIn }) => {
  await signIn(page)
  // 古い URL（/places）は、最後の図の上に、場所のモーダルを開いた形
  await page.goto('/places')
  await expect(placesDialog(page)).toBeVisible()
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=places$/)
  // ログインのときに、場所「自宅」が 1 つできている（場所が無い状態は、もう起きない）
  await expect(row(page, '自宅')).toHaveCount(1)
  await expect(row(page, '自宅')).toContainText('実物 0 個')
  await expect(page.getByText(EMPTY)).toHaveCount(0)

  await page.getByRole('textbox', { name: '場所の名前' }).fill('居間')
  await page.getByRole('button', { name: '場所を作る' }).click()

  // 作ると、その場所の結線図へ進む（最初の図「全体」へ移る）。モーダルは閉じる
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
  await expect(placesDialog(page)).toHaveCount(0)
  await expect(barMenu(page, '結線図を選ぶ')).toHaveText(/全体/)
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
  await expect(page.getByText('実物を置いてください')).toBeVisible()

  // 帯の場所の名前から、場所のモーダル（一覧）へ
  await openPlacesModal(page)
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=places$/)
  await expect(row(page, '居間')).toHaveCount(1)
  await expect(row(page, '居間')).toContainText('実物 0 個')
  await expect(row(page, '自宅')).toHaveCount(1)
  await expect(page.getByText(EMPTY)).toHaveCount(0)

  // 名前のリンクで、その場所へ移り、モーダルは閉じる（?m= を残さない）
  await row(page, '自宅').getByRole('link', { name: '自宅', exact: true }).click()
  await expect(placesDialog(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
})

test('名前を変える。消す', async ({ page, signIn }) => {
  await signIn(page)
  const def = await createDefinition(page, { name: '置く機器' })
  const placeId = await createPlace(page, '仕事部屋')
  await addItem(page, placeId, { definition_id: def.id })
  await addItem(page, placeId, { definition_id: def.id, x: 300 })
  await page.goto('/places')

  // 名前を変える
  await row(page, '仕事部屋').getByRole('button', { name: '名前を変える' }).click()
  const input = page.getByRole('textbox', { name: '新しい名前' })
  await expect(input).toBeFocused()
  // 欄の Esc は、欄だけを閉じる（モーダルは残る）
  await page.keyboard.press('Escape')
  await expect(input).toHaveCount(0)
  await expect(placesDialog(page)).toBeVisible()
  await row(page, '仕事部屋').getByRole('button', { name: '名前を変える' }).click()
  await input.fill('書斎')
  await placesDialog(page).getByRole('button', { name: '保存する' }).click()
  await expect(row(page, '書斎')).toContainText('実物 2 個')
  await expect(row(page, '仕事部屋')).toHaveCount(0)
  // 再読み込みしても、新しい名前
  await page.reload()
  await expect(row(page, '書斎')).toHaveCount(1)

  // 消す。確かめの文に、実物の数
  await row(page, '書斎').getByRole('button', { name: '削除する' }).click()
  await expect(page.getByText('この場所の実物 2 個と、その結線も消えます')).toBeVisible()
  await placesDialog(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(row(page, '書斎')).toHaveCount(0)
  await expect(row(page, '自宅')).toHaveCount(1)
  await expect(page.getByText(EMPTY)).toHaveCount(0)
  const res = await page.request.get(`/api/places/${placeId}/graph`)
  expect(res.status()).toBe(404)
})

test('最後の場所は、消せない', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/places')
  await expect(row(page, '自宅')).toHaveCount(1)
  const home = row(page, '自宅')
  await home.getByRole('button', { name: '削除する' }).click()
  await placesDialog(page).getByRole('button', { name: '削除を確定する' }).click()
  // サーバが 409 LAST_PLACE で断る。画面は誤りを出し、場所は残る（画面の文は区切り 9 の後の Task で決める）
  await expect(home.getByRole('alert')).toBeVisible()
  await page.reload()
  await expect(row(page, '自宅')).toHaveCount(1)
  const list = await (await page.request.get('/api/places')).json()
  expect(list.places.map((p: { name: string }) => p.name)).toEqual(['自宅'])
  const res = await page.request.delete(`/api/places/${list.places[0].id}`, { headers: HEADERS })
  expect(res.status()).toBe(409)
  expect((await res.json()).error.code).toBe('LAST_PLACE')
})

test('ほかの人の場所は、見つからない', async ({ page, other, signIn }) => {
  await signIn(page)
  await other.signIn()
  const placeId = await createPlace(other.page, '寿限無の部屋')

  await page.goto(`/places/${placeId}`)
  await expect(page.getByRole('heading', { name: '場所が見つかりません' })).toBeVisible()
  await expect(page.getByText('寿限無の部屋')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '場所の一覧へ' })).toBeVisible()
})
