import { test, expect, addItem, createDefinition, createPlace, HEADERS } from './fixtures'
import { diagram, waitFitted } from './flow'

// ホーム画面に置く（manifest）と、画面のファイルを端末に残す（Service Worker）。設計書 5.19。
// ほかの spec は Service Worker を止めている（playwright.config.ts）。ここだけ動かす
test.use({ serviceWorkers: 'allow' })

test('manifest：リンクがあり、表示は standalone、アイコン 3 つが取れる', async ({ page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(href).toBe('/manifest.webmanifest')
  const res = await page.request.get(href!)
  expect(res.status()).toBe(200)
  const manifest = (await res.json()) as { display: string; icons: { src: string; sizes: string; purpose?: string }[] }
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons).toHaveLength(3)
  expect(manifest.icons.filter((i) => i.purpose === 'maskable')).toHaveLength(1)
  for (const icon of manifest.icons) {
    const r = await page.request.get(icon.src)
    expect(r.status(), icon.src).toBe(200)
    expect(r.headers()['content-type']).toContain('image/png')
  }
})

test('開くと Service Worker が用意され、通信が無くても、読み込み直した画面が出る。API は控えから返らない', async ({ page, context }) => {
  await page.goto('/')
  // 用意ができるまで待つ（ready は、有効になった Service Worker の登録を返す）
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(new URL(scope).pathname).toBe('/')

  await context.setOffline(true)
  try {
    await page.reload()
    // 白い画面にならず、アプリの名前の見出しが出る（いまは「サーバにつながりません」の画面。通信が無いときの中身は、Task 7）
    await expect(page.getByRole('heading', { name: 'connections' })).toBeVisible()
    // 画面を返したのは Service Worker
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
    // API は、画面のファイルとして扱わない（通信が無ければ、失敗する）
    const ok = await page.evaluate(async () => {
      try {
        return (await fetch('/api/health')).ok
      } catch {
        return 'failed'
      }
    })
    expect(ok).toBe('failed')
  } finally {
    await context.setOffline(false)
  }
})

test('通信が無いとき、/api/ への移動は、アプリの画面（index.html）で受けない', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  await page.reload()
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

  await context.setOffline(true)
  try {
    // Service Worker が受けなければ、通信が無いので、移動そのものが失敗する
    const failed = await page.goto('/api/health').then(
      () => false,
      () => true,
    )
    expect(failed).toBe(true)
    await expect(page.getByRole('heading', { name: 'connections' })).toHaveCount(0)
  } finally {
    await context.setOffline(false)
  }
})

test('公開の画面（/s/…）を開いただけの、鍵のない新しいブラウザには、Service Worker を登録しない', async ({ page, signIn, browser }, testInfo) => {
  await signIn(page)
  const def = await createDefinition(page, { name: 'テレビ' })
  const placeId = await createPlace(page, '居間')
  await addItem(page, placeId, { definition_id: def.id })
  const res = await page.request.put(`/api/places/${placeId}/share`, { headers: HEADERS })
  expect(res.status()).toBe(200)
  const { token } = (await res.json()) as { token: string }

  const { baseURL, viewport, isMobile, hasTouch, userAgent } = testInfo.project.use
  const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent, serviceWorkers: 'allow' })
  try {
    const shared = await context.newPage()
    await shared.goto(`/s/${token}`)
    await waitFitted(diagram(shared))
    // 画面が出て、通信が落ち着くまで待っても、登録は無い（/ を開いたときは、この間に登録される）
    await shared.waitForLoadState('networkidle')
    expect(await shared.evaluate(async () => (await navigator.serviceWorker.getRegistration()) === undefined)).toBe(true)
  } finally {
    await context.close()
  }
})
