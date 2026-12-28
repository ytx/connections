import { test, expect, HEADERS } from './fixtures'
import { openMainMenu, openSettings, settingsDialog, startButton } from './flow'

// 案内の画面（鍵が無いとき）
const welcome = (page: import('@playwright/test').Page) => page.getByRole('heading', { name: 'connections' })

test('案内の画面：ロゴ、「はじめる」、「復元する」。本番のビルドに、開発用のコードと Google のコードは無い', async ({ page }) => {
  await page.goto('/')
  await expect(welcome(page)).toBeAttached()
  await expect(startButton(page)).toBeVisible()
  await expect(page.getByRole('button', { name: '復元する' })).toBeVisible()
  await expect(page.locator('input, textarea')).toHaveCount(0)

  const srcs = await page.locator('script[src]').evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).src))
  expect(srcs.length).toBeGreaterThan(0)
  for (const src of srcs) {
    expect(new URL(src).origin).toBe(new URL(page.url()).origin)
    const body = await (await page.request.get(src)).text()
    expect(body).not.toContain('dev-login')
    expect(body).not.toContain('accounts.google.com')
  }
})

test('復元の欄：開くと焦点はファイルの欄。押せるものは 44 px 以上（狭い画面）', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: '復元する' }).click()
  const file = page.getByLabel('復元用のキーのファイル')
  await expect(file).toBeFocused()
  if (testInfo.project.name === 'mobile') {
    for (const target of [file, page.getByLabel('復元用のキーを貼る'), page.getByRole('button', { name: '復元する' }), page.getByRole('button', { name: 'やめる' })]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  }
})

test('「はじめる」→ 図が開く → 読み込み直しても、そのまま', async ({ page }) => {
  // 画面から始めるので、fixture の signIn は使わない。後片付け（退会）は、ここで行う
  try {
    await page.goto('/definitions/5')
    await startButton(page).click()
    // 最初の場所「自宅」の結線図「全体」
    await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+$/)
    await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
    const url = page.url()

    await page.reload()
    await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
    expect(page.url()).toBe(url)
    await expect(startButton(page)).toHaveCount(0)
  } finally {
    // 作れなかったとき（401）は、消す相手がいない
    const res = await page.request.delete('/api/account', { headers: HEADERS })
    expect([200, 401]).toContain(res.status())
  }
})

test('Cookie を消すと、案内の画面', async ({ page, context, signIn }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  const saved = await context.cookies()

  await context.clearCookies()
  try {
    await page.reload()
    await expect(startButton(page)).toBeVisible()
    await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toHaveCount(0)
  } finally {
    // 後片付け（退会）のために、失敗しても鍵を戻す
    await context.addCookies(saved)
  }
})

test('メニュー（☰）：日・英と配色の行、バージョン、定義、設定。押せない項目。配色は押すたびに入れ替わり、読み込み直しても残る', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  // OS の配色はライト（Playwright の既定）
  await page.emulateMedia({ colorScheme: 'light' })
  const menu = await openMainMenu(page)
  await expect(menu).toHaveAccessibleDescription(/^v \S+$/)
  for (const name of ['日本語 / English', 'マニュアル', 'リリースノート']) {
    const item = menu.getByRole('menuitem', { name })
    await expect(item).toHaveAttribute('aria-disabled', 'true')
    await expect(item).toHaveAccessibleDescription('準備中')
  }
  await expect(menu.getByRole('menuitem', { name: /ログアウト|管理/ })).toHaveCount(0)
  // 項目は、画面の中に収まり、44 px 以上の高さ
  const viewport = page.viewportSize()!
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
  const items = await menu.getByRole('menuitem').all()
  expect(items).toHaveLength(6)
  // 「定義」（定義のモーダルを開く）は、押せる項目で、「設定」の上
  await expect(menu.getByRole('menuitem').nth(2)).toHaveText('定義')
  await expect(menu.getByRole('menuitem').nth(2)).not.toHaveAttribute('aria-disabled', 'true')
  await expect(menu.getByRole('menuitem').nth(3)).toContainText('設定')
  for (const item of items) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // 押せない項目の「準備中」は、右の端に見える文字で出し、名前と同じ 1 行に収める
  for (const name of ['マニュアル', 'リリースノート']) {
    const item = menu.getByRole('menuitem', { name, exact: true })
    const soon = item.getByText('準備中', { exact: true })
    await expect(soon).toBeVisible()
    const [ib, sb] = [(await item.boundingBox())!, (await soon.boundingBox())!]
    expect(ib.height).toBeLessThan(52)
    expect(ib.x + ib.width - (sb.x + sb.width)).toBeLessThan(24)
  }
  // 日・英は、アイコンの横に「準備中」を 1 行で
  const lang = menu.getByRole('menuitem', { name: '日本語 / English' })
  await expect(lang.getByText('準備中', { exact: true })).toBeVisible()
  expect((await lang.boundingBox())!.height).toBeLessThan(52)

  await menu.getByRole('menuitem', { name: 'ダークにする' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  // 押しても、メニューは閉じない。名前は反対になる
  await expect(menu.getByRole('menuitem', { name: 'ライトにする' })).toBeFocused()

  await page.reload()
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const again = await openMainMenu(page)
  await again.getByRole('menuitem', { name: 'ライトにする' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  // Esc で閉じて、焦点は ☰ へ
  await page.keyboard.press('Escape')
  await expect(again).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'メニュー', exact: true })).toBeFocused()
})

test('設定を開いて閉じると、焦点は ☰ へ戻る', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '自宅', level: 1 })).toBeVisible()
  const dialog = await openSettings(page)
  await expect(page).toHaveURL(/\?m=settings$/)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'メニュー', exact: true })).toBeFocused()
})

test('退会する', async ({ page, signIn }) => {
  await signIn(page)
  // 古い URL（/account）は、最後の図の上に、設定のモーダルを開いた形
  await page.goto('/account')
  await expect(page).toHaveURL(/\/places\/\d+\/diagrams\/\d+\?m=settings$/)
  const dialog = settingsDialog(page)

  await dialog.getByRole('button', { name: '退会する' }).click()
  await expect(dialog.getByText('サーバのデータを、すべて消します。ほかの端末からも見えなくなり、復元用のキーを持っていても、元に戻せません')).toBeVisible()
  await dialog.getByRole('button', { name: '退会を確定する' }).click()
  await expect(startButton(page)).toBeVisible()
  // 退会の後、URL に ?m= は残らない
  await expect(page).not.toHaveURL(/[?&]m=/)

  // 退会した後は、だれでもない
  const me = await page.request.get('/api/me')
  expect((await me.json()).user).toBeNull()
})

test('別サイトからの書き込みは通らない', async ({ page }) => {
  // ヘッダがあれば通る側は、fixtures.ts の start（「はじめる」で 201）が、どのテストでも確かめている
  const res = await page.request.post('/api/account')
  expect(res.status()).toBe(403)
  expect((await res.json()).error.code).toBe('CSRF')
})

test('Cookie は、スクリプトから読めない', async ({ page, context, signIn }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'メニュー', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.cookie)).not.toContain('cx_session')

  const cookie = (await context.cookies()).find((c) => c.name === 'cx_session')
  expect(cookie).toBeDefined()
  expect(cookie?.httpOnly).toBe(true)
  expect(cookie?.sameSite).toBe('Lax')
})

test('深いパスでも画面が出る', async ({ page }) => {
  await page.goto('/some/deep/path')
  await expect(startButton(page)).toBeVisible()
})
