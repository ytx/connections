import type { Page } from '@playwright/test'
import { test, expect, createDefinition, createPlace, deleteDefinition, firstDiagram, getDefinition, publishByAdmin, updateDefinition } from './fixtures'
import { catalogSection, defSection, defsDialog, dialog, expectTouchHeight, openCatalog, openDefinitions } from './flow'

// 探すと取り込むは、メニュー（☰）の「定義」のモーダルの「探して取り込む」。定義の内容は、その上に積むモーダル（?m=def:{id}。閉じると定義のモーダルへ戻る）。
// 探す・取り込むの相手は、公開中の定義だけ（区切り 11）。相手の定義は、作った後に、管理者が公開する（publishByAdmin）

// 2 つの幅が並行して動くので、検索の語は、テストごと・幅ごとに違うものにする
const tagOf = (testInfo: { line: number; project: { name: string } }) => `tk${testInfo.line}${testInfo.project.name}`

// 探すの結果の一覧の行（画面のほかの一覧の行を数えない）
const resultItems = (page: Page) => catalogSection(page).getByRole('list', { name: '検索の結果' }).getByRole('listitem')
// 開いているモーダル（1 度に 1 つ。積んだモーダルを開いている間、下の定義のモーダルは描かない）
const modal = (page: Page) => page.getByRole('dialog')

// 場所を作って、その結線図を開く。結線図の道（/places/{id}/diagrams/{id}）を返す
async function openPlace(page: Page): Promise<string> {
  const placeId = await createPlace(page, '居間')
  const path = `/places/${placeId}/diagrams/${await firstDiagram(page, placeId)}`
  await page.goto(path)
  return path
}

// 画面の文と、title と aria-label の属性の値（目に見えない文も含めて、持ち主が出ないことを確かめる）
async function visibleAndLabels(page: Page): Promise<string> {
  const text = await page.locator('body').innerText()
  const attrs = await page
    .locator('[title], [aria-label]')
    .evaluateAll((els) => els.flatMap((e) => [e.getAttribute('title') ?? '', e.getAttribute('aria-label') ?? '']))
  return [text, ...attrs].join('\n')
}

// 「探して取り込む」で語を入れて、1 件を開く（内容のモーダル）
async function findAndOpen(page: Page, tag: string, title: string) {
  const section = await openCatalog(page)
  await section.getByRole('searchbox', { name: '探す言葉' }).fill(tag)
  await section.getByRole('button', { name: '探す', exact: true }).click()
  await expect(resultItems(page)).toHaveCount(1)
  await expectTouchHeight(section.getByRole('link', { name: title }))
  await section.getByRole('link', { name: title }).click()
  await expect(dialog(page, title)).toBeVisible()
}

// 開いている相手の定義を取り込み、写しの id を返す（写しの内容のモーダルに置き換わる）
async function importOpened(page: Page): Promise<number> {
  await modal(page).getByRole('button', { name: '取り込む', exact: true }).click()
  await expect(modal(page).getByRole('link', { name: '変更する' })).toBeVisible()
  const m = new URL(page.url()).search.match(/^\?m=def:(\d+)$/)
  expect(m).not.toBeNull()
  return Number(m?.[1])
}

test('探して、取り込む', async ({ page, other, admin, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `取り込む機器 ${tag}`
  await signIn(page)
  await other.signIn()
  await admin.signIn()
  const src = await createDefinition(other.page, { name: title })
  await publishByAdmin(other.page, admin.page, src.id)
  const path = await openPlace(page)

  await findAndOpen(page, tag, title)
  // ほかの人の定義なので、「変更する」は無く、「取り込む」がある
  await expect(modal(page).getByRole('link', { name: '変更する' })).toHaveCount(0)
  const copyId = await importOpened(page)
  await expect(dialog(page, title)).toBeVisible()
  await expect(modal(page).getByRole('table').getByRole('row')).toHaveCount(3)

  // 閉じると、定義のモーダルに戻る。「探して取り込む」の行は「取り込み済み」（探した言葉と結果は残る）。「自分の定義」に写しが出ている
  await modal(page).getByRole('button', { name: '閉じる' }).click()
  await expect(page).toHaveURL(new RegExp(`${path}\\?m=defs$`))
  await expect(catalogSection(page).getByRole('searchbox', { name: '探す言葉' })).toHaveValue(tag)
  await expect(resultItems(page).first()).toContainText('取り込み済み')
  const list = await openDefinitions(page)
  await expect(list.getByRole('link', { name: title })).toHaveCount(1)
  await expect(list.getByRole('link', { name: title })).toHaveAttribute('href', `${path}?m=def:${copyId}`)
})

test('持ち主が出ない', async ({ page, other, admin, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `持ち主の見えない機器 ${tag}`
  await signIn(page)
  const otherId = await other.signIn()
  await admin.signIn()
  const { id } = await createDefinition(other.page, { name: title })
  await publishByAdmin(other.page, admin.page, id)

  const path = await openPlace(page)
  // 画面が呼んだ API の応答を集める
  const bodies: Promise<string>[] = []
  page.on('response', (res) => {
    if (res.url().includes('/api/')) bodies.push(res.text().catch(() => '（読めなかった応答）'))
  })

  await findAndOpen(page, tag, title) // 探すの結果から、内容のモーダルへ
  const shown = new URL(page.url())
  expect(shown.pathname + shown.search).toBe(`${path}?m=def:${id}`)

  const texts = [await visibleAndLabels(page)]
  // 「戻る」で内容のモーダルが閉じ、定義のモーダルに戻る。探すの結果が残っている
  await page.goBack()
  await expect(modal(page)).toHaveCount(1)
  await expect(defsDialog(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${path}\\?m=defs$`))
  await expect(resultItems(page)).toHaveCount(1)
  texts.push(await visibleAndLabels(page))

  for (const text of texts) {
    expect(text).not.toContain(otherId)
  }
  const responses = await Promise.all(bodies)
  // 探す、定義の表示の応答が含まれている
  expect(responses.some((b) => b.includes(title))).toBe(true)
  for (const body of responses) {
    expect(body).not.toContain(otherId)
    expect(body).not.toContain('（読めなかった応答）')
  }
})

test('更新を選んで取り込む', async ({ page, other, admin, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `元の機器 ${tag}`
  const newTitle = `新しい機器 ${tag}`
  await signIn(page)
  await other.signIn()
  await admin.signIn()
  const src = await createDefinition(other.page, { name: title })
  await publishByAdmin(other.page, admin.page, src.id)
  await openPlace(page)

  await findAndOpen(page, tag, title)
  const copyId = await importOpened(page)

  // 写しのメモを自分で書く
  await modal(page).getByRole('link', { name: '変更する' }).click()
  await modal(page).getByLabel('メモ', { exact: true }).fill('自分のメモ')
  await modal(page).getByRole('button', { name: '保存する' }).click()
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${copyId}$`))
  await expect(modal(page).getByText('自分のメモ')).toBeVisible()
  await modal(page).getByRole('button', { name: '閉じる' }).click()

  // 2 人目が、製品名を変え、メモを書き、ポートを 1 個足す
  const before = await getDefinition(other.page, src.id)
  await updateDefinition(other.page, src.id, before.version, {
    name: newTitle,
    memo: '相手のメモ',
    ports: [...before.ports, { label: 'USB-A 前面', shape: 'usb-a', gender: 'female', standard: '' }],
  })
  // 直すと確認待ちに戻る（取り込み元の更新は、公開中になるまで見えない）。管理者が、もう一度、公開する
  await publishByAdmin(other.page, admin.page, src.id)

  // 読み込み直して、定義のモーダルの「更新があります」から、差分のモーダルへ
  await page.reload()
  const list = await openDefinitions(page)
  // 名前は定義ごとに違う（見える文字は「更新があります」）。幅 390 では、題名のリンクも、このリンクも、指で押せる高さ
  const update = list.getByRole('link', { name: `${title}に更新があります。差分を確かめる`, exact: true })
  await expect(update).toHaveText('更新があります')
  await expectTouchHeight(update)
  await expectTouchHeight(list.getByRole('link', { name: title, exact: true }))
  await update.click()
  const merge = dialog(page, '取り込む')
  await expect(merge).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`\\?m=def-merge:${copyId}&other=${src.id}$`))
  // 差分に、製品名、メモ、足すポート
  await expect(merge.getByRole('region', { name: '項目の違い' })).toBeVisible()
  await expect(merge.getByRole('checkbox', { name: '製品名', exact: true })).toBeVisible()
  await expect(merge.getByRole('checkbox', { name: 'メモ', exact: true })).toBeVisible()
  await expect(merge.getByRole('region', { name: '相手にだけあるポート' }).getByRole('checkbox', { name: 'USB-A 前面' })).toBeVisible()

  // 製品名と、足すポートだけを選ぶ
  await merge.getByRole('checkbox', { name: '製品名', exact: true }).check()
  await merge.getByRole('checkbox', { name: 'USB-A 前面' }).check()
  await expect(merge.getByRole('checkbox', { name: 'メモ', exact: true })).not.toBeChecked()
  await merge.getByRole('button', { name: '選んだものを取り込む' }).click()

  await expect(page).toHaveURL(new RegExp(`\\?m=def:${copyId}$`))
  const after = dialog(page, newTitle)
  await expect(after).toBeVisible()
  await expect(after.getByRole('cell', { name: 'USB-A 前面' })).toBeVisible()
  await expect(after.getByRole('table').getByRole('row')).toHaveCount(4)
  await expect(after.getByText('自分のメモ')).toBeVisible()
  await expect(after.getByText('相手のメモ')).toHaveCount(0)

  // 閉じると定義のモーダルに戻り、「更新があります」が消えている（メモは取り込まなかったが、確認済みになる）
  await after.getByRole('button', { name: '閉じる' }).click()
  await expect(page).toHaveURL(/\?m=defs$/)
  await expect(defSection(page).getByRole('link', { name: newTitle })).toBeVisible()
  await expect(defSection(page).getByRole('link', { name: /に更新があります/ })).toHaveCount(0)
})

test('元が消えても、写しは残る', async ({ page, other, admin, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `消えていく元 ${tag}`
  await signIn(page)
  await other.signIn()
  await admin.signIn()
  const src = await createDefinition(other.page, { name: title })
  await publishByAdmin(other.page, admin.page, src.id)
  await openPlace(page)

  await findAndOpen(page, tag, title)
  const copyId = await importOpened(page)
  await expect(modal(page).getByRole('region', { name: '取り込み元' })).toBeVisible()

  await deleteDefinition(other.page, src.id)

  await page.reload()
  await expect(modal(page)).toHaveCount(1)
  await modal(page).getByRole('button', { name: '閉じる' }).click()
  const list = await openDefinitions(page)
  await expect(list.getByRole('link', { name: title })).toHaveCount(1)
  await list.getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${copyId}$`))
  await expect(dialog(page, title)).toBeVisible()
  await expect(modal(page).getByRole('region', { name: '取り込み元' })).toHaveCount(0)
})

test('取り込み済みの定義', async ({ page, other, admin, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `取り込み済みの機器 ${tag}`
  await signIn(page)
  await other.signIn()
  await admin.signIn()
  const src = await createDefinition(other.page, { name: title })
  await publishByAdmin(other.page, admin.page, src.id)
  const path = await openPlace(page)

  await findAndOpen(page, tag, title)
  const copyId = await importOpened(page)

  // 古い URL で元を開く → 図の上のモーダル
  await page.goto(`/definitions/${src.id}`)
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${src.id}$`))
  await expect(modal(page).getByText('この定義は、取り込み済みです')).toBeVisible()
  await expect(modal(page).getByRole('button', { name: '取り込む', exact: true })).toHaveCount(0)
  await expect(modal(page).getByRole('link', { name: '写しを開く' })).toHaveAttribute('href', `${path}?m=def:${copyId}`)
  await modal(page).getByRole('link', { name: '写しを開く' }).click()
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${copyId}$`))
  await expect(modal(page).getByRole('link', { name: '変更する' })).toBeVisible()
  // モーダルからモーダルへは置き換え。閉じると、図に 1 度で戻る
  await modal(page).getByRole('button', { name: '閉じる' }).click()
  await expect(modal(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`${path}$`))
})

test('汎用の定義を探して、取り込む', async ({ page, signIn }) => {
  await signIn(page)
  const path = await openPlace(page)
  const section = await openCatalog(page)
  await section.getByRole('searchbox', { name: '探す言葉' }).fill('HDMI ケーブル')
  await section.getByRole('button', { name: '探す', exact: true }).click()
  // ほかのテストが同じ名前の定義を作っても、「汎用」の印のある行は 1 つ。汎用の定義は先頭に並ぶ
  const generic = resultItems(page)
    .filter({ has: page.getByText('汎用', { exact: true }) })
    .filter({ has: page.getByRole('link', { name: 'HDMI ケーブル', exact: true }) })
  await expect(generic).toHaveCount(1)
  await expect(resultItems(page).first()).toContainText('汎用')
  await generic.getByRole('link', { name: 'HDMI ケーブル', exact: true }).click()
  await expect(dialog(page, 'HDMI ケーブル')).toBeVisible()
  await expect(modal(page).getByText('汎用', { exact: true })).toBeVisible()
  await expect(modal(page).getByRole('link', { name: '変更する' })).toHaveCount(0)

  const copyId = await importOpened(page)
  await expect(dialog(page, 'HDMI ケーブル')).toBeVisible()
  // 写しは自分の定義。「汎用」の印は付かない
  await expect(modal(page).getByText('汎用', { exact: true })).toHaveCount(0)
  await expect(modal(page).getByRole('table').getByRole('row')).toHaveCount(3)

  await modal(page).getByRole('button', { name: '閉じる' }).click()
  const list = await openDefinitions(page)
  await expect(list.getByRole('link', { name: 'HDMI ケーブル（汎用）', exact: true })).toHaveCount(1)
  await expect(list.getByRole('link', { name: 'HDMI ケーブル（汎用）', exact: true })).toHaveAttribute('href', `${path}?m=def:${copyId}`)
})
