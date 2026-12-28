import type { BrowserContext, Page } from '@playwright/test'
import { test, expect, addItem, createDefinition, createPlace, createRoom, placeItem, type DefinitionOver } from './fixtures'
import { barMenu, box, centerIn, closeSheet, detailPane, diagram, expectDetailShown, listPane, openMainMenu, openSettings, openTab, placeButton, showFrame, waitFitted } from './flow'

// 通信がないとき（設計書 5.19）。Service Worker が 3 つの GET（/api/me、/api/places、/api/places/{id}/graph）の応答を端末に残し、
// サーバに届かないときに、その控えを返す。画面は、帯で知らせ、図を読み取り専用にする。
// ほかの spec は Service Worker を止めている（playwright.config.ts）。ここだけ動かす
test.use({ serviceWorkers: 'allow' })

const PC: DefinitionOver = {
  name: 'PC',
  width_cm: 45,
  depth_cm: 20,
  ports: [{ label: 'LAN', shape: 'rj45', gender: 'female', standard: '' }],
}

// 帯の文（web/src/pwa/OfflineBand.tsx）。時刻は端末の時刻
const BAND = /^通信がありません。\d{1,2}月\d{1,2}日 \d{1,2}時\d{2}分に取得した内容です$/
const offlineBand = (page: Page) => page.getByRole('status').filter({ hasText: '通信がありません' })
const boxesOf = (page: Page) => diagram(page).getByRole('group', { name: /^(機器|ケーブル|アダプタ): / })

// Service Worker の用意を待ち、読み込み直して、このページを受け持たせる（最初の 1 枚目は受け持たない）
async function controlled(page: Page) {
  await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  await page.reload()
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

async function offline(context: BrowserContext, run: () => Promise<void>) {
  await context.setOffline(true)
  try {
    await run()
  } finally {
    await context.setOffline(false)
  }
}

test('通信がないとき：最後に取得した内容を、読み取り専用で出す。開いたことのない場所は出せない。通信が戻ると、いつもの形に戻る', async ({ page, context, signIn }) => {
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '実家')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 100, y_cm: 150 })
  const otherId = await createPlace(page, '別荘')

  // 通信があるうちに開く（控えができる）
  await page.goto(`/places/${placeId}`)
  await expect(boxesOf(page)).toHaveCount(1)
  await controlled(page)
  await expect(boxesOf(page)).toHaveCount(1)
  await expect(offlineBand(page)).toHaveCount(0)

  await offline(context, async () => {
    // 1. 読み込み直すと、図が出る。帯に「通信がありません」と時刻
    await page.reload()
    await expect(boxesOf(page)).toHaveCount(1)
    await waitFitted(diagram(page))
    await expect(offlineBand(page)).toHaveText(BAND)
    // 一覧に、足すための入力が無い
    await openTab(page, '一覧')
    await expect(listPane(page).getByRole('combobox', { name: '足す' })).toHaveCount(0)
    // 帯の図のメニューに「結線図を管理…」が無い（図は選べる）
    await closeSheet(page)
    await barMenu(page, '結線図を選ぶ').click()
    await expect(page.getByRole('list', { name: '結線図を選ぶ' }).getByRole('link')).toHaveCount(1)
    await expect(page.getByRole('button', { name: '結線図を管理…' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    // 箱を選ぶと、詳細が出る（名前の欄は無い）
    const frame = diagram(page)
    await showFrame(frame)
    const pcBox = box(page, '機器: PC')
    await centerIn(frame, pcBox)
    await pcBox.getByText('PC', { exact: true }).click()
    await expectDetailShown(page)
    await expect(detailPane(page).getByRole('heading', { name: '機器 PC' })).toBeVisible()
    await expect(detailPane(page).getByRole('textbox')).toHaveCount(0)
    await closeSheet(page)
    // ☰ の「設定」「定義」は押せない
    const menu = await openMainMenu(page)
    for (const name of ['定義', '設定']) {
      const item = menu.getByRole('menuitem', { name })
      await expect(item).toHaveAttribute('aria-disabled', 'true')
      await expect(item).toHaveAccessibleDescription('通信がないため、開けません')
    }
    // 押しても開かない（押せない項目は、Playwright の click が待ち続けるので、焦点を置いて Enter）
    await menu.getByRole('menuitem', { name: '設定' }).focus()
    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
    await expect(page.getByRole('dialog', { name: '設定' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // 配置図も、読み取り専用（部屋を管理…が無い）
    await page.goto(`/places/${placeId}/plan/${roomId}`)
    await expect(page.getByRole('region', { name: '配置図', exact: true }).getByRole('group', { name: /^実物: / })).toHaveCount(1)
    await expect(offlineBand(page)).toHaveText(BAND)
    await barMenu(page, '部屋を選ぶ').click()
    await expect(page.getByRole('button', { name: '部屋を管理…' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // 2. 開いたことのない場所
    await page.goto(`/places/${otherId}`)
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('通信がないため、表示できません')
    await expect(alert.getByRole('button', { name: 'やり直す' })).toBeVisible()
  })

  // 3. 通信が戻る → 「やり直す」で出る。帯が消え、一覧の入力が戻る
  await page.getByRole('alert').getByRole('button', { name: 'やり直す' }).click()
  await expect(placeButton(page)).toHaveText(/別荘/)
  await expect(page.getByText('通信がないため、表示できません')).toHaveCount(0)
  await expect(offlineBand(page)).toHaveCount(0)
  await page.goto(`/places/${placeId}`)
  await expect(boxesOf(page)).toHaveCount(1)
  await openTab(page, '一覧')
  await expect(listPane(page).getByRole('combobox', { name: '足す' })).toBeVisible()
  await expect(offlineBand(page)).toHaveCount(0)
})

test('通信がないまま開いた画面も、ブラウザが通信の戻りを知らせると（読み込み直さずに）帯が消え、いつもの形に戻る', async ({ page, context, signIn }) => {
  await signIn(page)
  const pcDef = await createDefinition(page, PC)
  const placeId = await createPlace(page, '実家')
  await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  await page.goto(`/places/${placeId}`)
  await expect(boxesOf(page)).toHaveCount(1)
  await controlled(page)

  await context.setOffline(true)
  try {
    await page.reload()
    await expect(offlineBand(page)).toHaveText(BAND)
  } finally {
    await context.setOffline(false)
  }
  // ブラウザが通信の戻りを知らせる（online）と、開いている場所の内容を取り直し、サーバの応答で帯が消える。
  // Playwright の setOffline は、Service Worker が受け持つページに online・offline の知らせを出さない（navigator.onLine も true のまま）ので、
  // ブラウザの知らせの代わりに、ここで出す
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(offlineBand(page)).toHaveCount(0)
  await openTab(page, '一覧')
  await expect(listPane(page).getByRole('combobox', { name: '足す' })).toBeVisible()
})

test('退会した後に、通信なしで開いても、前の人の場所の名前は、どこにも出ない', async ({ page, context, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '前の人の部屋')
  await page.goto(`/places/${placeId}`)
  await expect(placeButton(page)).toHaveText(/前の人の部屋/)
  await controlled(page)
  await expect(placeButton(page)).toHaveText(/前の人の部屋/)
  // 控えができている
  const kept = () =>
    page.evaluate(async () => {
      if (!(await caches.has('connections-api'))) return []
      const cache = await caches.open('connections-api')
      return (await cache.keys()).map((r) => new URL(r.url).pathname)
    })
  await expect.poll(kept).toContain(`/api/places/${placeId}/graph`)

  // 設定から退会する（このブラウザの鍵も無くなる）
  const dialog = await openSettings(page)
  await dialog.getByRole('button', { name: '退会する' }).click()
  await dialog.getByRole('button', { name: '退会を確定する' }).click()
  await expect(page.getByRole('button', { name: 'はじめる' })).toBeVisible()
  await expect.poll(kept).toEqual([])

  await offline(context, async () => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'connections' })).toBeVisible()
    await expect(page.getByText('前の人の部屋')).toHaveCount(0)
    await page.goto(`/places/${placeId}`)
    await expect(page.getByRole('heading', { name: 'connections' })).toBeVisible()
    await expect(page.getByText('前の人の部屋')).toHaveCount(0)
  })
})
