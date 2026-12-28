import type { Page } from '@playwright/test'
import { test, expect, createDefinition, createPlace } from './fixtures'
import { catalogSection, dialog, openCatalog, openDefinition, openDefinitions, openMainMenu } from './flow'

// 定義の公開（区切り 11。設計書 5.16「定義の公開」「管理の画面」）。
// 持ち主が「みんなに公開する」→ 確認待ちの間は、ほかの人の「探す」に出ない → 管理者が「公開する」→ 出て、取り込める
// → 持ち主が中身を直すと、確認待ちに戻り、「探す」から消える。
// 手元には Claude の API キーが無いので、「まとめて確認する」は出ない（本物の Claude は呼ばない）

// 2 つの幅が並行して動くので、検索の語は、幅ごとに違うものにする
const tagOf = (testInfo: { line: number; project: { name: string } }) => `pub${testInfo.line}${testInfo.project.name}`

const resultItems = (page: Page) => catalogSection(page).getByRole('list', { name: '検索の結果' }).getByRole('listitem')

// 場所を作って、その図を開く
async function openPlace(page: Page) {
  const placeId = await createPlace(page, '居間')
  await page.goto(`/places/${placeId}`)
  await expect(page.getByRole('heading', { name: '居間', level: 1 })).toBeVisible()
}

// 「探して取り込む」で語を探す
async function search(page: Page, tag: string) {
  const section = await openCatalog(page)
  await section.getByRole('searchbox', { name: '探す言葉' }).fill(tag)
  await section.getByRole('button', { name: '探す', exact: true }).click()
  return section
}

test('公開を申し込み、管理者が公開すると、ほかの人が探して取り込める。直すと、確認待ちに戻り、探すから消える', async ({ page, other, admin, signIn }, testInfo) => {
  const tag = tagOf(testInfo)
  const title = `公開するハブ ${tag}`
  const ownerId = await signIn(page)
  await other.signIn()
  await admin.signIn()
  await createDefinition(page, { name: title, memo: 'みんなに見せるメモ' })

  // A：内容のモーダルの「公開」の節から、申し込む
  await openPlace(page)
  const modal = await openDefinition(page, title)
  const publish = modal.getByRole('region', { name: '公開' })
  await expect(publish.getByText('公開していません')).toBeVisible()
  await expect(publish.getByText('メモとリンクも、ほかの人に見えます。確認のために、内容を Anthropic の Claude に送ります')).toBeVisible()
  await publish.getByRole('button', { name: 'みんなに公開する' }).click()
  await expect(publish.getByText('確認を待っています')).toBeVisible()
  await expect(publish.getByRole('button', { name: '公開をやめる' })).toBeVisible()
  await modal.getByRole('button', { name: '閉じる' }).click()
  // 確認待ちは、行に印を出さない
  await expect((await openDefinitions(page)).getByRole('img', { name: '公開中' })).toHaveCount(0)

  // B：確認待ちの間は、探すに出ない
  await openPlace(other.page)
  await search(other.page, tag)
  await expect(catalogSection(other.page).getByText('見つかりません。自分で登録できます')).toBeVisible()

  // 管理者：メニューの「管理」から、管理のモーダル。確認待ちに出ている。「まとめて確認する」は出ない（API キーが無い）
  await openPlace(admin.page)
  const menu = await openMainMenu(admin.page)
  await menu.getByRole('menuitem', { name: '管理' }).click()
  const review = dialog(admin.page, '管理')
  await expect(review).toBeVisible()
  await expect(admin.page).toHaveURL(/[?&]m=review$/)
  await expect(review.getByRole('group', { name: '状態' }).getByRole('button', { name: /^確認待ち \d+ 件$/ })).toHaveAttribute('aria-pressed', 'true')
  const row = review.getByRole('article', { name: title, exact: true })
  await expect(row).toBeVisible()
  await expect(row.getByText('みんなに見せるメモ')).toBeVisible()
  // 持ち主の番号は出さない
  await expect(review.getByText(ownerId)).toHaveCount(0)
  await expect(review.getByRole('button', { name: 'まとめて確認する' })).toHaveCount(0)
  // 「公開しない」は理由の欄を開く。空では送らない。Esc で欄だけを閉じる
  await row.getByRole('button', { name: '公開しない' }).click()
  await expect(row.getByRole('textbox', { name: '公開しない理由' })).toBeFocused()
  await row.getByRole('button', { name: '公開しないと決める' }).click()
  await expect(row.getByRole('alert')).toHaveText('公開しない理由を入れてください')
  await admin.page.keyboard.press('Escape')
  await expect(row.getByRole('textbox', { name: '公開しない理由' })).toHaveCount(0)
  await expect(review).toBeVisible()
  await expect(row.getByRole('button', { name: '公開しない' })).toBeFocused()
  // 公開する
  await row.getByRole('button', { name: '公開する' }).click()
  await expect(review.getByRole('status')).toHaveText(`「${title}」を公開しました`)
  await expect(row).toHaveCount(0)

  // B：探すに出て、取り込める
  await other.page.reload()
  await search(other.page, tag)
  await expect(resultItems(other.page)).toHaveCount(1)
  await catalogSection(other.page).getByRole('link', { name: title }).click()
  const theirs = dialog(other.page, title)
  await theirs.getByRole('button', { name: '取り込む', exact: true }).click()
  await expect(theirs.getByRole('link', { name: '変更する' })).toBeVisible()
  // 取り込んだまま変えていない写しは、公開できない
  await expect(theirs.getByRole('region', { name: '公開' }).getByText('取り込み元と同じ内容です。変えてから、公開できます')).toBeVisible()
  await expect(theirs.getByRole('button', { name: 'みんなに公開する' })).toHaveCount(0)
  await theirs.getByRole('button', { name: '閉じる' }).click()

  // A：公開中。定義のモーダルの行に、公開中の印
  await page.reload()
  await expect((await openDefinitions(page)).getByRole('img', { name: '公開中' })).toHaveCount(1)
  const mine = await openDefinition(page, title)
  await expect(mine.getByRole('region', { name: '公開' }).getByText('公開中です')).toBeVisible()
  await mine.getByRole('button', { name: '閉じる' }).click()

  // A が画面で中身を直すと、確認待ちに戻る。B の探すから消える
  const editing = await openDefinition(page, title)
  await editing.getByRole('link', { name: '変更する' }).click()
  const form = dialog(page, '定義を変更')
  await form.getByLabel('メモ', { exact: true }).fill('直したメモ')
  await form.getByRole('button', { name: '保存する' }).click()
  const edited = dialog(page, title)
  await expect(edited.getByText('直したメモ')).toBeVisible()
  await expect(edited.getByRole('region', { name: '公開' }).getByText('確認を待っています')).toBeVisible()
  await expect(edited.getByRole('region', { name: '公開' }).getByRole('button', { name: '公開をやめる' })).toBeVisible()
  await other.page.reload()
  await search(other.page, tag)
  await expect(catalogSection(other.page).getByText('見つかりません。自分で登録できます')).toBeVisible()
})

test('管理者でない人が ?m=review を開いても、何も出さずに閉じる。メニューに「管理」は無い', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '居間')
  await page.goto(`/places/${placeId}?m=review`)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}$`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const menu = await openMainMenu(page)
  await expect(menu.getByRole('menuitem', { name: '管理' })).toHaveCount(0)
})
