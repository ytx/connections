import { test, expect } from './fixtures'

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
