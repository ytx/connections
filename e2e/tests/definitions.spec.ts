import { test, expect, createDefinition } from './fixtures'

const EMPTY = 'まだ、定義がありません'

test('登録して、一覧に出る', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/definitions')
  await expect(page.getByText(EMPTY)).toBeVisible()

  await page.getByRole('link', { name: '新しく登録する' }).click()
  await expect(page.getByRole('heading', { name: '定義を登録' })).toBeVisible()
  await page.getByRole('radio', { name: '機器' }).check()
  await page.getByLabel('製品名').fill('通し ドック')

  await page.getByRole('button', { name: 'ポートを足す' }).click()
  await page.getByLabel('ポート 1 の表示名').fill('HDMI 1')
  await page.getByLabel('ポート 1 の形').selectOption({ label: 'HDMI' })
  await page.getByLabel('ポート 1 のオスとメス').selectOption({ label: 'メス' })
  await page.getByRole('button', { name: 'ポートを足す' }).click()
  await page.getByLabel('ポート 2 の表示名').fill('LAN')
  await page.getByLabel('ポート 2 の形').selectOption({ label: 'LAN（RJ45）' })
  await page.getByLabel('ポート 2 のオスとメス').selectOption({ label: 'メス' })
  await page.getByRole('button', { name: '登録する' }).click()

  // 表示のページ
  await expect(page).toHaveURL(/\/definitions\/\d+$/)
  await expect(page.getByRole('heading', { name: '通し ドック' })).toBeVisible()
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(3) // 見出し + ポート 2 行
  await expect(page.getByRole('cell', { name: 'HDMI 1' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'LAN', exact: true })).toBeVisible()

  // 一覧に 1 行。再読み込みしても出る
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    else await page.goto('/definitions')
    await expect(page.getByRole('link', { name: '通し ドック' })).toHaveCount(1)
    await expect(page.getByText(EMPTY)).toHaveCount(0)
  }
})

test('型番だけ、ポートの名前なしで登録すると、型番の見出しと、作られたポートの名前が出る', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/definitions/new')
  await expect(page.getByLabel('製品名')).toHaveAccessibleDescription('空なら、型番を名前として使います')
  await page.getByLabel('型番').fill('E2E-100')

  // 名前なしの HDMI 入力を 2 つと、USB-A のホスト
  for (const [n, shape, direction] of [
    [1, 'HDMI', '入力'],
    [2, 'HDMI', '入力'],
    [3, 'USB-A', 'ホスト'],
  ] as const) {
    await page.getByRole('button', { name: 'ポートを足す' }).click()
    await page.getByLabel(`ポート ${n} の形`).selectOption({ label: shape })
    await page.getByLabel(`ポート ${n} のオスとメス`).selectOption({ label: 'メス' })
    await page.getByLabel(`ポート ${n} の向き`).selectOption({ label: direction })
  }
  await expect(page.getByLabel('ポート 1 の表示名')).toHaveAttribute('placeholder', 'HDMI 入力 1')
  await expect(page.getByLabel('ポート 3 の表示名')).toHaveAttribute('placeholder', 'USB-A ホスト')
  await page.getByRole('button', { name: '登録する' }).click()

  await expect(page).toHaveURL(/\/definitions\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: 'E2E-100' })).toBeVisible()
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(4) // 見出し + ポート 3 行
  await expect(rows.nth(1).getByRole('cell').first()).toHaveText('HDMI 入力 1')
  await expect(rows.nth(2).getByRole('cell').first()).toHaveText('HDMI 入力 2')
  await expect(rows.nth(3).getByRole('cell').first()).toHaveText('USB-A ホスト')
  await expect(rows.nth(3).getByRole('cell').nth(3)).toHaveText('ホスト')

  // 一覧にも、型番の名前で出る
  await page.goto('/definitions')
  await expect(page.getByRole('link', { name: 'E2E-100' })).toHaveCount(1)
})

test('直すと、内容が変わる', async ({ page, signIn }) => {
  await signIn(page)
  const { id } = await createDefinition(page, { name: '直す前の名前' })

  await page.goto(`/definitions/${id}`)
  await page.getByRole('link', { name: '変更する' }).click()
  await expect(page.getByRole('heading', { name: '定義を変更' })).toBeVisible()
  await page.getByLabel('製品名').fill('直した後の名前')
  await page.getByRole('button', { name: 'ポート 2 を消す' }).click()
  await page.getByRole('button', { name: '保存する' }).click()

  await expect(page).toHaveURL(new RegExp(`/definitions/${id}$`))
  await expect(page.getByRole('heading', { name: '直した後の名前' })).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2) // 見出し + ポート 1 行
  await expect(page.getByRole('cell', { name: 'HDMI 1' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'LAN', exact: true })).toHaveCount(0)
})

test('入力の誤りが、欄に出る', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/definitions/new')

  // 型番と製品名の両方が空
  await page.getByRole('button', { name: '登録する' }).click()
  await expect(page.getByLabel('製品名')).toHaveAccessibleDescription(/型番か製品名の、どちらかを入れてください/)
  await expect(page.getByText('型番か製品名の、どちらかを入れてください')).toBeVisible()

  // 購入のリンクが、リンクの形でない
  await page.getByLabel('製品名').fill('誤りのある機器')
  await page.getByLabel('購入のリンク').fill('javascript:alert(1)')
  await page.getByRole('button', { name: '登録する' }).click()
  await expect(page.getByLabel('購入のリンク')).toHaveAccessibleDescription(/https:\/\/ で始まる URL を入れてください/)
  await expect(page.getByText('http:// か https:// で始まる URL を入れてください')).toBeVisible()
  await expect(page).toHaveURL(/\/definitions\/new$/)

  // 一覧は空のまま
  await page.goto('/definitions')
  await expect(page.getByText(EMPTY)).toBeVisible()
})

test('消す', async ({ page, signIn }) => {
  await signIn(page)
  const { id } = await createDefinition(page, { name: '消す機器' })

  await page.goto(`/definitions/${id}`)
  await page.getByRole('button', { name: '削除する' }).click()
  await expect(page.getByText('この定義を消します。元に戻せません')).toBeVisible()
  await page.getByRole('button', { name: '削除を確定する' }).click()

  await expect(page).toHaveURL(/\/definitions$/)
  await expect(page.getByText(EMPTY)).toBeVisible()
  await expect(page.getByRole('link', { name: '消す機器' })).toHaveCount(0)
})

test('深いパスを直接開ける', async ({ page, context, signIn }) => {
  await signIn(page)
  const { id } = await createDefinition(page, { name: '直接開く機器' })
  const path = `/definitions/${id}`

  await page.goto(path)
  await expect(page.getByRole('heading', { name: '直接開く機器' })).toBeVisible()

  // 未ログイン（Cookie を消す）で同じパスを開くと、ログインの画面。パスは変わらない
  await context.clearCookies()
  await page.goto(path)
  await expect(page.getByText('このサーバでは、Google ログインが設定されていません')).toBeVisible()
  await expect(page.getByRole('heading', { name: '直接開く機器' })).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe(path)
})
