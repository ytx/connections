import type { Page } from '@playwright/test'
import { test, expect, createPlace, firstDiagram } from './fixtures'
import { openSettings } from './flow'

// 図のページ（場所「居間」の最初の結線図）を開き、その URL を返す
async function openDiagram(page: Page): Promise<string> {
  const placeId = await createPlace(page, '居間')
  const url = `/places/${placeId}/diagrams/${await firstDiagram(page, placeId)}`
  await page.goto(url)
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
  // 空の図（実物を置いていない）
  await expect(page.getByText('実物を置いてください')).toBeVisible()
  return url
}

const settings = (page: Page) => page.getByRole('dialog', { name: '設定' })
const noModal = (page: Page) => expect(page).not.toHaveURL(/[?&]m=/)

test('?m=settings で設定が開く。Esc で閉じ、URL から m が消える', async ({ page, signIn }) => {
  await signIn(page)
  const url = await openDiagram(page)
  await page.goto(`${url}?m=settings`)
  const dialog = settings(page)
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-modal', 'true')
  await expect(dialog.getByRole('button', { name: '退会する' })).toBeVisible()
  // 開いたら、焦点は中の最初の欄（配色の「OS に合わせる」）
  await expect(dialog.getByRole('checkbox', { name: 'OS に合わせる' })).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`${url}$`))
  // 後ろが、また操作できる
  await expect(page.locator('#root')).not.toHaveAttribute('inert')
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
})

test('閉じるボタンで閉じる。背景を押しても閉じない', async ({ page, signIn }) => {
  await signIn(page)
  const url = await openDiagram(page)
  await page.goto(`${url}?m=settings`)
  await expect(settings(page)).toBeVisible()

  // 背景（モーダルの外の隅）を押す。狭い画面では、モーダルが画面いっぱいなので、モーダルの中を押すことになる
  await page.locator('.modal-backdrop').click({ position: { x: 4, y: 4 } })
  await expect(settings(page)).toBeVisible()
  await expect(page).toHaveURL(/[?&]m=settings/)

  await settings(page).getByRole('button', { name: '閉じる' }).click()
  await expect(settings(page)).toHaveCount(0)
  await noModal(page)
})

test('ブラウザの「戻る」で閉じる', async ({ page, signIn }) => {
  await signIn(page)
  const url = await openDiagram(page)
  await page.goto(`${url}?m=settings`)
  await expect(settings(page)).toBeVisible()
  await page.goBack()
  await expect(settings(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`${url}$`))
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
})

test('開いている間は、後ろは押せない。Tab で後ろへ行かない', async ({ page, signIn }) => {
  await signIn(page)
  const url = await openDiagram(page)
  await page.goto(`${url}?m=settings`)
  const dialog = settings(page)
  await expect(dialog).toBeVisible()
  await expect(page.locator('#root')).toHaveAttribute('inert', '')

  // 後ろのボタンは、押せない（モーダルの背景がかぶる）。焦点も入らない（inert）
  const back = page.locator('#root').getByRole('link', { name: 'Connections（図へ戻る）' })
  await expect(back.click({ timeout: 1_000 })).rejects.toThrow()
  expect(await back.evaluate((b) => ((b as HTMLElement).focus(), document.activeElement === b))).toBe(false)
  await expect(page).toHaveURL(/[?&]m=settings/)

  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
  }
})

test('モーダルの中の退会の確かめ: 押せる。Esc は確かめだけを閉じる', async ({ page, signIn }) => {
  await signIn(page)
  const url = await openDiagram(page)
  await page.goto(`${url}?m=settings`)
  const dialog = settings(page)
  await dialog.getByRole('button', { name: '退会する' }).click()
  await expect(dialog.getByText('このブラウザのデータを、すべて消します。サーバに保存したデータも消えるので、復元用のキーを持っていても、元に戻せません')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'やめる' })).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(dialog.getByText('このブラウザのデータを、すべて消します。サーバに保存したデータも消えるので、復元用のキーを持っていても、元に戻せません')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/[?&]m=settings/)
  await expect(dialog.getByRole('button', { name: '退会する' })).toBeFocused()

  // 確かめの「やめる」は、押せる（inert の外にある）
  await dialog.getByRole('button', { name: '退会する' }).click()
  await dialog.getByRole('button', { name: 'やめる' }).click()
  await expect(dialog.getByRole('button', { name: '退会する' })).toBeVisible()
})

test('知らない m では、何も開かず、落ちない。m が外れる', async ({ page, signIn }) => {
  await signIn(page)
  const url = await openDiagram(page)
  for (const m of ['xyz', 'def:abc', 'def:0', 'def:1e3']) {
    await page.goto(`${url}?m=${m}`)
    await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
    await noModal(page)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('#root')).not.toHaveAttribute('inert')
  }
})

test('画面から開いたモーダルで、Esc を素早く 2 度押しても、図のページに残る（前の画面まで戻らない）', async ({ page, signIn }) => {
  await signIn(page)
  // 前のページは、図の画面でないページ（「ページが見つかりません」）
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible()
  const url = await openDiagram(page)
  // アバターのメニューの「設定」で開く（履歴を 1 つ足す）
  await openSettings(page)
  await expect(page).toHaveURL(new RegExp(`${url}\\?m=settings$`))

  // 同じタスクの中で 2 度（戻る処理が終わる前に、2 度目が来る）
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await expect(settings(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`${url}$`))
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
  // 戻った先は図のページ（1 つだけ戻った）。その前は、図の画面でないページ
  await page.goBack()
  await expect(page).toHaveURL(/\/no-such-page$/)
})
