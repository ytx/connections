import { test, expect } from './fixtures'
import { openAvatarMenu, openSettings, settingsDialog, signOutFromMenu } from './flow'

test('未ログインの画面', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'connections' })).toBeVisible()
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()
  await expect(page.locator('input')).toHaveCount(0)

  // 本番のビルドには、代替のログインが入っていない
  const srcs = await page.locator('script[src]').evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).src))
  expect(srcs.length).toBeGreaterThan(0)
  for (const src of srcs) {
    const body = await (await page.request.get(src)).text()
    expect(body).not.toContain('dev-login')
  }
})

test('ログインして、ログアウトする', async ({ page, account, signIn }) => {
  await signIn(page)
  // ログインの直後に、図の画面にいる（/ は、最後に開いていた図へ。初めてなら、最初の場所「自宅」の結線図「全体」）
  await page.goto('/')
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  // アカウント（名前とメールアドレス）は、アバターのメニューの「設定」から
  const dialog = await openSettings(page)
  await expect(page).toHaveURL(/\?m=settings$/)
  await expect(dialog.getByText(account.name)).toBeVisible()
  await expect(dialog.getByText(account.email)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  // 閉じると、焦点はアバターのメニューのボタンへ戻る
  await expect(page.getByRole('button', { name: 'アカウントのメニュー' })).toBeFocused()

  await signOutFromMenu(page)

  await page.reload()
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()
  await expect(page.getByText(account.email)).toHaveCount(0)
})

test('アバターのメニュー：アカウント名とバージョン。押せない項目。配色を変えると、読み込み直しても残る', async ({ page, account, signIn }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  const menu = await openAvatarMenu(page)
  // アカウント名とバージョンは、メニューの説明（項目ではない）
  await expect(menu).toHaveAccessibleDescription(new RegExp(`${account.name}.*v \\S+`))
  for (const name of ['日本語 / English', 'マニュアル', 'リリースノート']) {
    const item = menu.getByRole('menuitem', { name })
    await expect(item).toHaveAttribute('aria-disabled', 'true')
    await expect(item).toHaveAccessibleDescription('準備中')
  }
  // 項目は、画面の中に収まり、44 px 以上の高さ
  const viewport = page.viewportSize()!
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
  const items = [...(await menu.getByRole('menuitem').all()), ...(await menu.getByRole('menuitemradio').all())]
  expect(items).toHaveLength(8)
  for (const item of items) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // 押せない 3 つは、右の端に「準備中」を見える文字で出し、名前と同じ 1 行に収める
  for (const name of ['日本語 / English', 'マニュアル', 'リリースノート']) {
    const item = menu.getByRole('menuitem', { name, exact: true })
    await expect(item).toHaveAccessibleDescription('準備中')
    const soon = item.getByText('準備中', { exact: true })
    await expect(soon).toBeVisible()
    const [ib, sb] = [(await item.boundingBox())!, (await soon.boundingBox())!]
    expect(ib.height).toBeLessThan(52)
    expect(ib.x + ib.width - (sb.x + sb.width)).toBeLessThan(24)
  }

  await menu.getByRole('menuitemradio', { name: 'ダーク' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(menu.getByRole('menuitemradio', { name: 'ダーク' })).toHaveAttribute('aria-checked', 'true')
  // 選んでも、メニューは閉じない
  await expect(menu).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const again = await openAvatarMenu(page)
  await expect(again.getByRole('menuitemradio', { name: 'ダーク' })).toHaveAttribute('aria-checked', 'true')
  // 端末に合わせる（属性を外す）
  await again.getByRole('menuitemradio', { name: '端末に合わせる' }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme')
  await page.reload()
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme')
})

test('退会する', async ({ page, account, signIn }) => {
  const before = await signIn(page)
  // 古い URL（/account）は、最後の図の上に、設定のモーダルを開いた形
  await page.goto('/account')
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=settings$/)
  const dialog = settingsDialog(page)
  await expect(dialog.getByText(account.email)).toBeVisible()

  await dialog.getByRole('button', { name: '退会する' }).click()
  await expect(dialog.getByText('退会すると、登録した内容がすべて消えます。元に戻せません')).toBeVisible()
  await dialog.getByRole('button', { name: '退会を確定する' }).click()
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()
  // 退会の後、URL に ?m= は残らない
  await expect(page).not.toHaveURL(/[?&]m=/)

  // 退会した後は、誰としても入っていない
  const me = await page.request.get('/api/me')
  expect((await me.json()).user).toBeNull()

  // 同じアドレスで、新しい利用者として入れる
  const after = await signIn(page)
  expect(after).not.toBe(before)
  await page.goto('/account')
  await expect(settingsDialog(page).getByText(account.email)).toBeVisible()
})

test('別サイトからの書き込みは通らない', async ({ page }) => {
  const res = await page.request.post('/api/auth/logout')
  expect(res.status()).toBe(403)
  expect((await res.json()).error.code).toBe('CSRF')

  // 同じ要求でも、ヘッダがあれば通る
  const ok = await page.request.post('/api/auth/logout', { headers: { 'X-Connections-Request': '1' } })
  expect(ok.status()).toBe(200)
})

test('Cookie は、スクリプトから読めない', async ({ page, context, signIn }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'アカウントのメニュー' })).toBeVisible()
  expect(await page.evaluate(() => document.cookie)).not.toContain('cx_session')

  const cookie = (await context.cookies()).find((c) => c.name === 'cx_session')
  expect(cookie).toBeDefined()
  expect(cookie?.httpOnly).toBe(true)
  expect(cookie?.sameSite).toBe('Lax')
})

test('深いパスでも画面が出る', async ({ page }) => {
  await page.goto('/some/deep/path')
  await expect(page.getByRole('heading', { name: 'connections' })).toBeVisible()
})
