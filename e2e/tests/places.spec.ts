import type { Page } from '@playwright/test'
import { test, expect, addItem, createDefinition, createPlace, HEADERS } from './fixtures'
import { barMenu, openPlacesModal, placesDialog } from './flow'

const EMPTY = '場所を作ると、機器を置いて、つなげます'

// 場所のモーダルの行（名前のボタンを含むもの）と、その名前のボタン
const row = (page: Page, name: string) =>
  placesDialog(page).getByRole('listitem').filter({ has: page.getByRole('button', { name, exact: true }) })
const nameButton = (page: Page, name: string) => row(page, name).getByRole('button', { name, exact: true })

// 結線図の画面の見出し（場所の名前）
const heading = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 })

test('場所を作り、結線図へ進む。選んで移り、「戻る」で前の場所へ', async ({ page, signIn }) => {
  await signIn(page)
  // 古い URL（/places）は、最後の図の上に、場所のモーダルを開いた形
  await page.goto('/places')
  await expect(placesDialog(page)).toBeVisible()
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=places$/)
  // ログインのときに、場所「自宅」が 1 つできている（場所が無い状態は、もう起きない）。いまの場所の印
  await expect(row(page, '自宅')).toHaveCount(1)
  await expect(row(page, '自宅')).toContainText('実物 0 個')
  await expect(nameButton(page, '自宅')).toHaveAttribute('aria-current', 'true')
  await expect(row(page, '自宅')).toContainText('いまの場所')
  await expect(page.getByText(EMPTY)).toHaveCount(0)

  await placesDialog(page).getByRole('textbox', { name: '場所の名前' }).fill('居間')
  await placesDialog(page).getByRole('button', { name: '場所を作る' }).click()

  // 作ると、その場所の結線図へ進む（最初の図「全体」へ移る）。モーダルは閉じる
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
  await expect(placesDialog(page)).toHaveCount(0)
  await expect(barMenu(page, '結線図を選ぶ')).toHaveText(/全体/)
  await expect(heading(page, '居間')).toBeVisible()
  await expect(page.getByText('実物を置いてください')).toBeVisible()
  const livingUrl = page.url()

  // 帯の場所の名前から、場所のモーダルへ。いまの場所（居間）に印
  await openPlacesModal(page)
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=places$/)
  await expect(row(page, '居間')).toContainText('実物 0 個')
  await expect(nameButton(page, '居間')).toHaveAttribute('aria-current', 'true')
  await expect(nameButton(page, '自宅')).not.toHaveAttribute('aria-current')
  await expect(page.getByText(EMPTY)).toHaveCount(0)

  // いまの場所を選ぶと、移らずに閉じるだけ
  await nameButton(page, '居間').click()
  await expect(placesDialog(page)).toHaveCount(0)
  expect(page.url()).toBe(livingUrl)

  // ほかの場所の名前で、その場所へ移り、モーダルは閉じる（?m= を残さない）
  await openPlacesModal(page)
  await nameButton(page, '自宅').click()
  await expect(placesDialog(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
  await expect(heading(page, '自宅')).toBeVisible()

  // 「戻る」で、前の場所（居間）の図へ。モーダルは開かない（開いた履歴を、移り先で置き換えたため）
  await page.goBack()
  await expect(heading(page, '居間')).toBeVisible()
  expect(page.url()).toBe(livingUrl)
  await expect(placesDialog(page)).toHaveCount(0)
})

test('名前を変える。ほかの場所を消す。いまの場所を消すと、ほかの場所へ移る', async ({ page, signIn }) => {
  await signIn(page)
  const def = await createDefinition(page, { name: '置く機器' })
  const workId = await createPlace(page, '仕事部屋')
  await addItem(page, workId, { definition_id: def.id })
  await addItem(page, workId, { definition_id: def.id, x: 300 })
  // いちばん新しく変えた場所（物置）が、/places の送り先（いまの場所）
  const storeId = await createPlace(page, '物置')
  await page.goto('/places')
  await expect(page).toHaveURL(new RegExp(`/places/${storeId}/diagrams/\\d+\\?m=places$`))
  await expect(nameButton(page, '物置')).toHaveAttribute('aria-current', 'true')

  // 名前を変える
  await row(page, '仕事部屋').getByRole('button', { name: '仕事部屋の名前を変える' }).click()
  const input = placesDialog(page).getByRole('textbox', { name: '新しい名前' })
  await expect(input).toBeFocused()
  // 欄の Esc は、欄だけを閉じる（モーダルは残る）。焦点は、名前を変えるボタンへ
  await page.keyboard.press('Escape')
  await expect(input).toHaveCount(0)
  await expect(placesDialog(page)).toBeVisible()
  await expect(row(page, '仕事部屋').getByRole('button', { name: '仕事部屋の名前を変える' })).toBeFocused()
  await row(page, '仕事部屋').getByRole('button', { name: '仕事部屋の名前を変える' }).click()
  await input.fill('書斎')
  // 書きかけがあれば、閉じるボタンで確かめる（確かめの Esc は、確かめだけを閉じる。欄は残る）
  await placesDialog(page).getByRole('button', { name: '閉じる' }).click()
  await expect(placesDialog(page).getByText('書きかけがあります。閉じますか')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(placesDialog(page).getByText('書きかけがあります。閉じますか')).toHaveCount(0)
  await expect(input).toHaveValue('書斎')
  await placesDialog(page).getByRole('button', { name: '保存する' }).click()
  await expect(row(page, '書斎')).toContainText('実物 2 個')
  await expect(row(page, '仕事部屋')).toHaveCount(0)
  await expect(placesDialog(page).getByRole('status')).toHaveText('名前を「書斎」に変えました')
  // 再読み込みしても、新しい名前
  await page.reload()
  await expect(row(page, '書斎')).toHaveCount(1)

  // ほかの場所を消す。確かめの文に、実物の数。確かめの Esc は、確かめだけを閉じる
  await row(page, '書斎').getByRole('button', { name: '書斎を消す' }).click()
  await expect(placesDialog(page).getByText('この場所の実物 2 個と、その結線も消えます')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(placesDialog(page).getByText('この場所の実物 2 個と、その結線も消えます')).toHaveCount(0)
  await expect(placesDialog(page)).toBeVisible()
  await row(page, '書斎').getByRole('button', { name: '書斎を消す' }).click()
  await placesDialog(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(row(page, '書斎')).toHaveCount(0)
  await expect(placesDialog(page).getByRole('status')).toHaveText('「書斎」を消しました')
  // いまの場所ではないので、移らない
  await expect(page).toHaveURL(new RegExp(`/places/${storeId}/diagrams/\\d+\\?m=places$`))
  expect((await page.request.get(`/api/places/${workId}/graph`)).status()).toBe(404)

  // いまの場所（物置）を消すと、残りの場所（自宅）の図へ移る。モーダルは開いたまま
  await row(page, '物置').getByRole('button', { name: '物置を消す' }).click()
  await expect(placesDialog(page).getByText('この場所を消します')).toBeVisible()
  await placesDialog(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(row(page, '物置')).toHaveCount(0)
  await expect(nameButton(page, '自宅')).toHaveAttribute('aria-current', 'true')
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=places$/)
  expect(page.url()).not.toContain(`/places/${storeId}`)
  await expect(placesDialog(page)).toBeVisible()
  await expect(page.getByText(EMPTY)).toHaveCount(0)
  // 閉じると、自宅の図。消した場所は、最後に開いた図として覚えていない
  await placesDialog(page).getByRole('button', { name: '閉じる' }).click()
  await expect(placesDialog(page)).toHaveCount(0)
  await expect(heading(page, '自宅')).toBeVisible()
  const last = await page.evaluate(() => localStorage.getItem('cx.last'))
  expect(last).not.toContain(`"place":${storeId}`)
  expect((await page.request.get(`/api/places/${storeId}/graph`)).status()).toBe(404)
})

test('いまの場所を消した後、ブラウザの「戻る」で、消した場所の「見つかりません」に着かず、残った場所の図にいる', async ({ page, signIn }) => {
  await signIn(page)
  const storeId = await createPlace(page, '物置')
  // 入口は、いちばん新しく変えた場所（物置）の図。帯から場所のモーダルを開く（履歴を 1 つ足す）
  await page.goto('/')
  await expect(heading(page, '物置')).toBeVisible()
  await openPlacesModal(page)
  await row(page, '物置').getByRole('button', { name: '物置を消す' }).click()
  await placesDialog(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(nameButton(page, '自宅')).toHaveAttribute('aria-current', 'true')
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=places$/)

  // 「戻る」の 1 回目は、モーダルを開く前の履歴（消した物置の図）。入口へ送られ、残った自宅の図にいる
  await page.goBack()
  await expect(heading(page, '自宅')).toBeVisible()
  await expect(page.getByRole('heading', { name: '場所が見つかりません' })).toHaveCount(0)
  expect(page.url()).not.toContain(`/places/${storeId}`)
})

test('最後の場所は、消せない', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/places')
  await expect(row(page, '自宅')).toHaveCount(1)
  const home = row(page, '自宅')
  // 消すボタンは押せない（aria-disabled）。理由は、見える文字で
  const remove = home.getByRole('button', { name: '自宅を消す' })
  await expect(remove).toHaveAttribute('aria-disabled', 'true')
  await expect(home.getByText('最後の場所は消せません')).toBeVisible()
  await expect(remove).toHaveAccessibleDescription('最後の場所は消せません')
  // aria-disabled のボタンは、Playwright が押せないものとして待つので、force で押す
  await remove.click({ force: true })
  await expect(placesDialog(page).getByRole('button', { name: '削除を確定する' })).toHaveCount(0)
  // サーバも断る（409 LAST_PLACE）
  const list = await (await page.request.get('/api/places')).json()
  expect(list.places.map((p: { name: string }) => p.name)).toEqual(['自宅'])
  const res = await page.request.delete(`/api/places/${list.places[0].id}`, { headers: HEADERS })
  expect(res.status()).toBe(409)
  expect((await res.json()).error.code).toBe('LAST_PLACE')
})

test('別のタブで場所が減っていたら、最後の場所を消そうとしても、文を出して一覧を取り直す', async ({ page, signIn }) => {
  await signIn(page)
  await createPlace(page, '物置')
  await page.goto('/places')
  await expect(row(page, '自宅')).toHaveCount(1)
  await expect(row(page, '物置')).toHaveCount(1)
  // 別のタブで、自宅を消した（画面の一覧には、まだ 2 つ）
  const list = await (await page.request.get('/api/places')).json()
  const homeId = list.places.find((p: { name: string }) => p.name === '自宅').id
  expect((await page.request.delete(`/api/places/${homeId}`, { headers: HEADERS })).status()).toBe(200)

  await row(page, '物置').getByRole('button', { name: '物置を消す' }).click()
  await placesDialog(page).getByRole('button', { name: '削除を確定する' }).click()
  await expect(placesDialog(page).getByRole('alert')).toHaveText('場所は、1 つ以上が要ります。最後の場所は消せません')
  await expect(row(page, '自宅')).toHaveCount(0)
  await expect(row(page, '物置').getByRole('button', { name: '物置を消す' })).toHaveAttribute('aria-disabled', 'true')

  // 消された場所を選ぶ（一覧を取り直す前の画面）と、文を出して、移らない
  await createPlace(page, '倉庫')
  await placesDialog(page).getByRole('button', { name: '閉じる' }).click()
  await openPlacesModal(page)
  await expect(row(page, '倉庫')).toHaveCount(1)
  const after = await (await page.request.get('/api/places')).json()
  const storageId = after.places.find((p: { name: string }) => p.name === '倉庫').id
  expect((await page.request.delete(`/api/places/${storageId}`, { headers: HEADERS })).status()).toBe(200)
  const before = page.url()
  await nameButton(page, '倉庫').click()
  await expect(placesDialog(page).getByRole('alert')).toHaveText('その場所は見つかりません。ほかの画面で消された可能性があります')
  await expect(row(page, '倉庫')).toHaveCount(0)
  expect(page.url()).toBe(before)
})

test('幅 768 px 未満では、行の押せる所が 44 px 以上', async ({ page, signIn }, info) => {
  test.skip(info.project.name !== 'mobile', '狭い画面だけ')
  await signIn(page)
  await createPlace(page, '物置')
  await page.goto('/places')
  const r = row(page, '自宅')
  for (const b of [nameButton(page, '自宅'), r.getByRole('button', { name: '自宅の名前を変える' }), r.getByRole('button', { name: '自宅を消す' })]) {
    const box = await b.boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(44)
    expect(box?.width).toBeGreaterThanOrEqual(44)
  }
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
