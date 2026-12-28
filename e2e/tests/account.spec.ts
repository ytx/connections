import { readFile } from 'node:fs/promises'
import type { Browser, Page, TestInfo } from '@playwright/test'
import { test, expect, HEADERS, createPlace } from './fixtures'
import { banner, openSettings, settingsDialog, startButton } from './flow'

// 復元用のキー（設計書 5.16）。キーの値は、テストの出力にも画像にも出さない
// （確かめは、真偽だけを比べる。expect に値そのものを渡すと、失敗したときに出力に出るため）

// トレース・画像・動画は残さない（失敗したときの記録に、ファイルの中身や貼った欄の値として、キーが入りうるため）
test.use({ trace: 'off', screenshot: 'off', video: 'off' })

const KEY_LINE = /^cxk1_[A-Za-z0-9_-]{43}\n$/
const NO_KEY_NOTE = '復元用のキーを、まだダウンロードしていません'
const AGAIN_TEXT = 'ダウンロードが始まらなかったときは、もう一度、ダウンロードしてください（前のキーは、もう使えません）'

const menuButton = (page: Page) => banner(page).getByRole('button', { name: 'メニュー', exact: true })

// 設定の「復元用のキーをダウンロード」（キーがあれば、確かめて「新しいキーを作る」）。保存されたファイルの中身を返す
async function downloadKey(page: Page, { replace }: { replace: boolean }): Promise<string> {
  const dialog = await openSettings(page)
  const region = dialog.getByRole('region', { name: '復元用のキー' })
  const waiting = page.waitForEvent('download')
  await region.getByRole('button', { name: '復元用のキーをダウンロード' }).click()
  if (replace) {
    await expect(region.getByText('新しいキーを作ります。前にダウンロードしたキーは、使えなくなります')).toBeVisible()
    await region.getByRole('button', { name: '新しいキーを作る' }).click()
  }
  const download = await waiting
  expect(download.suggestedFilename()).toBe('connections-key.txt')
  const body = await readFile(await download.path(), 'utf8')
  expect(KEY_LINE.test(body), 'ファイルの中身は、cxk1_ で始まるキーの 1 行と改行').toBe(true)
  await expect(region.getByText(AGAIN_TEXT)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settingsDialog(page)).toHaveCount(0)
  return body
}

// 鍵の無い、別のブラウザの文脈（1 人目と同じ幅）
async function freshContext(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport, isMobile, hasTouch, userAgent } = testInfo.project.use
  return browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent })
}

// 後片付け：その文脈の利用者を消す（鍵が無ければ 401。消す相手がいない）
async function leave(page: Page) {
  const res = await page.request.delete('/api/account', { headers: HEADERS })
  expect([200, 401]).toContain(res.status())
}

test('キーをダウンロード → 別のブラウザで、案内の画面から復元すると、同じ場所が見える。作り直すと、古いキーは使えない', async ({ page, signIn, browser }, testInfo) => {
  await signIn(page)
  await createPlace(page, '復元の確かめ')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '復元の確かめ', level: 1 })).toBeVisible()
  // まだキーが無い：☰ に印と説明
  await expect(menuButton(page)).toHaveAccessibleDescription(NO_KEY_NOTE)
  await expect(menuButton(page).locator('.main-menu-dot')).toBeVisible()

  const first = await downloadKey(page, { replace: false })
  // ダウンロードの後、印は消える
  await expect(menuButton(page).locator('.main-menu-dot')).toHaveCount(0)
  await expect(menuButton(page)).not.toHaveAttribute('aria-describedby')

  const context = await freshContext(browser, testInfo)
  const second = await context.newPage()
  try {
    await second.goto('/')
    await second.getByRole('button', { name: '復元する' }).click()
    await second.getByLabel('復元用のキーのファイル').setInputFiles({ name: 'connections-key.txt', mimeType: 'text/plain', buffer: Buffer.from(first) })
    await second.locator('form.restore-form').getByRole('button', { name: '復元する' }).click()
    await expect(second.getByRole('heading', { name: '復元の確かめ', level: 1 })).toBeVisible()
    await expect(startButton(second)).toHaveCount(0)

    // キーを作り直す（1 人目の画面）。古いキーは「キーが正しくありません」。新しいキーは通る。
    // （復元の失敗の上限は、手元の設定 accounts.restore_fails_per_hour で大きくしてある）
    const renewed = await downloadKey(page, { replace: true })
    expect(renewed === first, '作り直したキーは、前のキーと違う').toBe(false)
    const third = await freshContext(browser, testInfo)
    try {
      const p3 = await third.newPage()
      await p3.goto('/')
      await p3.getByRole('button', { name: '復元する' }).click()
      await p3.getByLabel('復元用のキーを貼る').fill(first.trim())
      await p3.locator('form.restore-form').getByRole('button', { name: '復元する' }).click()
      await expect(p3.getByRole('alert')).toHaveText('キーが正しくありません')
      await p3.getByLabel('復元用のキーを貼る').fill(renewed.trim())
      await p3.locator('form.restore-form').getByRole('button', { name: '復元する' }).click()
      await expect(p3.getByRole('heading', { name: '復元の確かめ', level: 1 })).toBeVisible()
      await leave(p3)
    } finally {
      await third.close()
    }
  } finally {
    // 復元した先の文脈も、後片付け（同じ利用者。1 人目の後片付けは 401 になる）
    await leave(second)
    await context.close()
  }
})

test('設定から復元：キーが無いと「いまのデータには、戻れなくなります」と確かめる。キーがあれば、切り替わることを知らせ、復元した利用者の場所が見える', async ({ page, signIn, other }) => {
  // 1 人目（復元する先）
  await signIn(page)
  await createPlace(page, '一人目の場所')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '一人目の場所', level: 1 })).toBeVisible()
  const firstKey = await downloadKey(page, { replace: false })

  // 2 人目（設定から、1 人目に替わる）
  await other.signIn()
  const b = other.page
  await createPlace(b, '二人目の場所')
  await b.goto('/')
  await expect(b.getByRole('heading', { name: '二人目の場所', level: 1 })).toBeVisible()

  // キーが無い：確かめが出る。「やめる」で戻る
  let dialog = await openSettings(b)
  let region = dialog.getByRole('region', { name: '復元用のキー' })
  await region.getByRole('button', { name: '復元する' }).click()
  await expect(region.getByText('いまのデータには、戻れなくなります')).toBeVisible()
  await region.getByRole('button', { name: 'やめる' }).click()
  await expect(region.getByText('いまのデータには、戻れなくなります')).toHaveCount(0)
  await b.keyboard.press('Escape')

  // 2 人目にもキーを作る（後で、2 人目に戻して消すため。API で）
  const made = await b.request.post('/api/account/key', { headers: HEADERS })
  expect(made.status()).toBe(200)
  const secondKey = ((await made.json()) as { key: string }).key
  try {
    await b.reload()
    await expect(b.getByRole('heading', { name: '二人目の場所', level: 1 })).toBeVisible()
    dialog = await openSettings(b)
    region = dialog.getByRole('region', { name: '復元用のキー' })
    await region.getByRole('button', { name: '復元する' }).click()
    await expect(region.getByText('いまのデータには、戻れなくなります')).toHaveCount(0)
    await expect(region.getByText('この端末は、復元したデータに切り替わります')).toBeVisible()
    await region.getByLabel('復元用のキーを貼る').fill(firstKey.trim())
    await region.locator('form.restore-form').getByRole('button', { name: '復元する' }).click()

    // 1 人目の場所が見え、2 人目の場所は見えない。モーダルは閉じ、?m= は外れる
    await expect(b.getByRole('heading', { name: '一人目の場所', level: 1 })).toBeVisible()
    await expect(settingsDialog(b)).toHaveCount(0)
    await expect(b).not.toHaveURL(/[?&]m=/)
    await expect(b.getByText('二人目の場所')).toHaveCount(0)
  } finally {
    // 2 人目に戻して消す（1 人目は、fixture が 1 人目の文脈で消す）
    const back = await b.request.post('/api/account/restore', { headers: HEADERS, data: { key: secondKey } })
    expect(back.status()).toBe(200)
    // other の fixture の後片付けが、この文脈の利用者（2 人目）を消す
  }
})
