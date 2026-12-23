import { test, expect } from './fixtures'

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
  // / は定義の一覧に移る。アカウントの画面へは、上のリンクから行く
  await page.goto('/')
  await expect(page).toHaveURL(/\/definitions$/)
  await page.getByRole('link', { name: 'アカウント' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByText(account.name)).toBeVisible()
  await expect(page.getByText(account.email)).toBeVisible()

  await page.getByRole('button', { name: 'ログアウト' }).click()
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()

  await page.reload()
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()
  await expect(page.getByText(account.email)).toHaveCount(0)
})

test('退会する', async ({ page, account, signIn }) => {
  const before = await signIn(page)
  await page.goto('/account')
  await expect(page.getByText(account.email)).toBeVisible()

  await page.getByRole('button', { name: '退会する' }).click()
  await expect(page.getByText('退会すると、登録した内容がすべて消えます。元に戻せません')).toBeVisible()
  await page.getByRole('button', { name: '退会を確定する' }).click()
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()

  // 退会した後は、誰としても入っていない
  const me = await page.request.get('/api/me')
  expect((await me.json()).user).toBeNull()

  // 同じアドレスで、新しい利用者として入れる
  const after = await signIn(page)
  expect(after).not.toBe(before)
  await page.goto('/account')
  await expect(page.getByText(account.email)).toBeVisible()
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
  await page.goto('/account')
  await expect(page.getByRole('button', { name: 'ログアウト' })).toBeVisible()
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
