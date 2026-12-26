import type { Page } from '@playwright/test'
import { test, expect, createDefinition, deleteDefinition, getDefinition, updateDefinition } from './fixtures'

// 2 つの幅が並行して動くので、検索の語は、テストごと・幅ごとに違うものにする
const tagOf = (testInfo: { line: number; project: { name: string } }) => `tk${testInfo.line}${testInfo.project.name}`

// 探すの結果の一覧の行（画面のほかの一覧の行を数えない）
const resultItems = (page: Page) => page.getByRole('list', { name: '検索の結果' }).getByRole('listitem')

// 画面の文と、title と aria-label の属性の値（目に見えない文も含めて、持ち主が出ないことを確かめる）
async function visibleAndLabels(page: Page): Promise<string> {
  const text = await page.locator('body').innerText()
  const attrs = await page
    .locator('[title], [aria-label]')
    .evaluateAll((els) => els.flatMap((e) => [e.getAttribute('title') ?? '', e.getAttribute('aria-label') ?? '']))
  return [text, ...attrs].join('\n')
}

// 探すで語を入れて、1 件を開く
async function findAndOpen(page: Page, tag: string, title: string) {
  await page.goto('/catalog')
  await page.getByRole('searchbox', { name: '探す言葉' }).fill(tag)
  await page.getByRole('button', { name: '探す' }).click()
  await expect(resultItems(page)).toHaveCount(1)
  await page.getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}

// 開いている相手の定義を取り込み、写しの id を返す
async function importOpened(page: Page): Promise<number> {
  await page.getByRole('button', { name: '取り込む' }).click()
  await expect(page.getByRole('link', { name: '変更する' })).toBeVisible()
  const m = new URL(page.url()).pathname.match(/^\/definitions\/(\d+)$/)
  expect(m).not.toBeNull()
  return Number(m?.[1])
}

test('探して、取り込む', async ({ page, other, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `取り込む機器 ${tag}`
  await signIn(page)
  await other.signIn()
  await createDefinition(other.page, { name: title })

  await findAndOpen(page, tag, title)
  // ほかの人の定義なので、「変更する」は無く、「取り込む」がある
  await expect(page.getByRole('link', { name: '変更する' })).toHaveCount(0)
  const copyId = await importOpened(page)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3)

  await page.goto('/definitions')
  await expect(page.getByRole('link', { name: title })).toHaveCount(1)
  await expect(page.getByRole('link', { name: title })).toHaveAttribute('href', `/definitions/${copyId}`)
})

test('持ち主が出ない', async ({ page, other, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `持ち主の見えない機器 ${tag}`
  await signIn(page)
  await other.signIn()
  const { id } = await createDefinition(other.page, { name: title })

  // 2 つの画面が呼んだ API の応答を集める
  const bodies: Promise<string>[] = []
  page.on('response', (res) => {
    if (res.url().includes('/api/')) bodies.push(res.text().catch(() => '（読めなかった応答）'))
  })

  await findAndOpen(page, tag, title) // 探す画面を経て、表示へ
  const shown = new URL(page.url()).pathname
  expect(shown).toBe(`/definitions/${id}`)

  const texts = [await visibleAndLabels(page)]
  await page.goBack()
  await expect(resultItems(page)).toHaveCount(1)
  texts.push(await visibleAndLabels(page))

  for (const text of texts) {
    expect(text).not.toContain(other.account.email)
    expect(text).not.toContain(other.account.name)
  }
  const responses = await Promise.all(bodies)
  // 探す、定義の表示の応答が含まれている
  expect(responses.some((b) => b.includes(title))).toBe(true)
  for (const body of responses) {
    expect(body).not.toContain(other.account.email)
    expect(body).not.toContain(other.account.name)
    expect(body).not.toContain('（読めなかった応答）')
  }
})

test('更新を選んで取り込む', async ({ page, other, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `元の機器 ${tag}`
  const newTitle = `新しい機器 ${tag}`
  await signIn(page)
  await other.signIn()
  const src = await createDefinition(other.page, { name: title })

  await findAndOpen(page, tag, title)
  const copyId = await importOpened(page)

  // 写しのメモを自分で書く
  await page.getByRole('link', { name: '変更する' }).click()
  await page.getByLabel('メモ', { exact: true }).fill('自分のメモ')
  await page.getByRole('button', { name: '保存する' }).click()
  await expect(page).toHaveURL(new RegExp(`/definitions/${copyId}$`))
  await expect(page.getByText('自分のメモ')).toBeVisible()

  // 2 人目が、製品名を変え、メモを書き、ポートを 1 個足す
  const before = await getDefinition(other.page, src.id)
  await updateDefinition(other.page, src.id, before.version, {
    name: newTitle,
    memo: '相手のメモ',
    ports: [...before.ports, { label: 'USB-A 前面', shape: 'usb-a', gender: 'female', standard: '' }],
  })

  await page.goto('/definitions')
  await page.getByRole('link', { name: '更新があります' }).click()
  await expect(page.getByRole('heading', { name: '取り込む' })).toBeVisible()
  // 差分に、製品名、メモ、足すポート
  await expect(page.getByRole('region', { name: '項目の違い' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '製品名', exact: true })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'メモ', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '相手にだけあるポート' }).getByRole('checkbox', { name: 'USB-A 前面' })).toBeVisible()

  // 製品名と、足すポートだけを選ぶ
  await page.getByRole('checkbox', { name: '製品名', exact: true }).check()
  await page.getByRole('checkbox', { name: 'USB-A 前面' }).check()
  await expect(page.getByRole('checkbox', { name: 'メモ', exact: true })).not.toBeChecked()
  await page.getByRole('button', { name: '選んだものを取り込む' }).click()

  await expect(page).toHaveURL(new RegExp(`/definitions/${copyId}$`))
  await expect(page.getByRole('heading', { name: newTitle })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'USB-A 前面' })).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(4)
  await expect(page.getByText('自分のメモ')).toBeVisible()
  await expect(page.getByText('相手のメモ')).toHaveCount(0)

  // 一覧の「更新があります」が消えている（メモは取り込まなかったが、確認済みになる）
  await page.goto('/definitions')
  await expect(page.getByRole('link', { name: newTitle })).toBeVisible()
  await expect(page.getByRole('link', { name: '更新があります' })).toHaveCount(0)
})

test('元が消えても、写しは残る', async ({ page, other, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `消えていく元 ${tag}`
  await signIn(page)
  await other.signIn()
  const src = await createDefinition(other.page, { name: title })

  await findAndOpen(page, tag, title)
  const copyId = await importOpened(page)
  await expect(page.getByRole('region', { name: '取り込み元' })).toBeVisible()

  await deleteDefinition(other.page, src.id)

  await page.goto('/definitions')
  await expect(page.getByRole('link', { name: title })).toHaveCount(1)
  await page.getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(new RegExp(`/definitions/${copyId}$`))
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByRole('region', { name: '取り込み元' })).toHaveCount(0)
})

test('取り込み済みの定義', async ({ page, other, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `取り込み済みの機器 ${tag}`
  await signIn(page)
  await other.signIn()
  const src = await createDefinition(other.page, { name: title })

  await findAndOpen(page, tag, title)
  const copyId = await importOpened(page)

  await page.goto(`/definitions/${src.id}`)
  await expect(page.getByText('この定義は、取り込み済みです')).toBeVisible()
  await expect(page.getByRole('button', { name: '取り込む', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '写しを開く' })).toHaveAttribute('href', `/definitions/${copyId}`)
  await page.getByRole('link', { name: '写しを開く' }).click()
  await expect(page).toHaveURL(new RegExp(`/definitions/${copyId}$`))
  await expect(page.getByRole('link', { name: '変更する' })).toBeVisible()
})

test('汎用の定義を探して、取り込む', async ({ page, signIn }) => {
  await signIn(page)
  await page.goto('/catalog')
  await page.getByRole('searchbox', { name: '探す言葉' }).fill('HDMI ケーブル')
  await page.getByRole('button', { name: '探す' }).click()
  // ほかのテストが同じ名前の定義を作っても、「汎用」の印のある行は 1 つ。汎用の定義は先頭に並ぶ
  const generic = resultItems(page)
    .filter({ has: page.getByText('汎用', { exact: true }) })
    .filter({ has: page.getByRole('link', { name: 'HDMI ケーブル', exact: true }) })
  await expect(generic).toHaveCount(1)
  await expect(resultItems(page).first()).toContainText('汎用')
  await generic.getByRole('link', { name: 'HDMI ケーブル', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'HDMI ケーブル' })).toBeVisible()
  await expect(page.getByText('汎用', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '変更する' })).toHaveCount(0)

  const copyId = await importOpened(page)
  await expect(page.getByRole('heading', { level: 1, name: 'HDMI ケーブル' })).toBeVisible()
  // 写しは自分の定義。「汎用」の印は付かない
  await expect(page.getByText('汎用', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3)

  await page.goto('/definitions')
  await expect(page.getByRole('link', { name: 'HDMI ケーブル（汎用）', exact: true })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'HDMI ケーブル（汎用）', exact: true })).toHaveAttribute('href', `/definitions/${copyId}`)
})
