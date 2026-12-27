import { test, expect, HEADERS, createDefinition, createPlace, firstDiagram, getDefinition, publishByAdmin, updateDefinition } from './fixtures'
import { catalogSection, defRow, defSection, dialog, expectTouchHeight, hitsAt, openCatalog, openDefinition, openDefinitions, panelTab, panelTabs, startButton, viewLink } from './flow'

// 定義は、結線図と配置図の左のパネルの「足す」から見る。内容・登録・変更は、図の上のモーダル（?m=def…）
const EMPTY = 'まだ、定義がありません'

test('登録して、一覧に出る', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '居間')
  const diagramId = await firstDiagram(page, placeId)
  await page.goto(`/places/${placeId}`)
  const section = await openDefinitions(page)
  await expect(section.getByText(EMPTY)).toBeVisible()
  // 0 件のときの案内の名前は、下の節の見出し（「探して取り込む」）と違える
  await expect(section.getByRole('button', { name: 'ほかの人の定義を探す', exact: true })).toBeVisible()
  await expect(section.getByRole('button', { name: '探して取り込む', exact: true })).toHaveCount(0)

  await section.getByRole('button', { name: '新しく登録する' }).click()
  const form = dialog(page, '定義を登録')
  await expect(form).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${diagramId}\\?m=def-new$`))
  await form.getByRole('radio', { name: '機器' }).check()
  await form.getByLabel('製品名').fill('通し ドック')

  await form.getByRole('button', { name: 'ポートを足す' }).click()
  await form.getByLabel('ポート 1 の表示名').fill('HDMI 1')
  await form.getByLabel('ポート 1 の形').selectOption({ label: 'HDMI' })
  await form.getByLabel('ポート 1 のオスとメス').selectOption({ label: 'メス' })
  await form.getByRole('button', { name: 'ポートを足す' }).click()
  await form.getByLabel('ポート 2 の表示名').fill('LAN')
  await form.getByLabel('ポート 2 の形').selectOption({ label: 'LAN（RJ45）' })
  await form.getByLabel('ポート 2 のオスとメス').selectOption({ label: 'メス' })
  await form.getByRole('button', { name: '登録する' }).click()

  // 内容のモーダルに置き換わる
  const shown = dialog(page, '通し ドック')
  await expect(shown).toBeVisible()
  await expect(page).toHaveURL(/\?m=def:\d+$/)
  const rows = shown.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(3) // 見出し + ポート 2 行
  await expect(shown.getByRole('cell', { name: 'HDMI 1' })).toBeVisible()
  await expect(shown.getByRole('cell', { name: 'LAN', exact: true })).toBeVisible()

  // 閉じると、図に戻る。「足す」の一覧に 1 行。再読み込みしても出る
  await shown.getByRole('button', { name: '閉じる' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${diagramId}$`))
  for (const reload of [false, true]) {
    if (reload) await page.reload()
    const list = await openDefinitions(page)
    await expect(list.getByRole('link', { name: '通し ドック' })).toHaveCount(1)
    await expectTouchHeight(list.getByRole('link', { name: '通し ドック' }))
    await expect(list.getByText(EMPTY)).toHaveCount(0)
  }
})

test('型番だけ、ポートの名前なしで登録すると、型番の見出しと、作られたポートの名前が出る', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '居間')
  await page.goto(`/places/${placeId}`)
  await (await openDefinitions(page)).getByRole('button', { name: '新しく登録する' }).click()
  const form = dialog(page, '定義を登録')
  await expect(form.getByLabel('製品名')).toHaveAccessibleDescription('空なら、型番を名前として使います')
  await form.getByLabel('型番').fill('E2E-100')

  // 名前なしの HDMI 入力を 2 つと、USB-A のホスト
  for (const [n, shape, direction] of [
    [1, 'HDMI', '入力'],
    [2, 'HDMI', '入力'],
    [3, 'USB-A', 'ホスト'],
  ] as const) {
    await form.getByRole('button', { name: 'ポートを足す' }).click()
    await form.getByLabel(`ポート ${n} の形`).selectOption({ label: shape })
    await form.getByLabel(`ポート ${n} のオスとメス`).selectOption({ label: 'メス' })
    await form.getByLabel(`ポート ${n} の向き`).selectOption({ label: direction })
  }
  await expect(form.getByLabel('ポート 1 の表示名')).toHaveAttribute('placeholder', 'HDMI 入力 1')
  await expect(form.getByLabel('ポート 3 の表示名')).toHaveAttribute('placeholder', 'USB-A ホスト')
  await form.getByRole('button', { name: '登録する' }).click()

  await expect(page).toHaveURL(/\?m=def:\d+$/)
  const shown = dialog(page, 'E2E-100')
  await expect(shown).toBeVisible()
  const rows = shown.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(4) // 見出し + ポート 3 行
  await expect(rows.nth(1).getByRole('cell').first()).toHaveText('HDMI 入力 1')
  await expect(rows.nth(2).getByRole('cell').first()).toHaveText('HDMI 入力 2')
  await expect(rows.nth(3).getByRole('cell').first()).toHaveText('USB-A ホスト')
  await expect(rows.nth(3).getByRole('cell').nth(3)).toHaveText('ホスト')

  // 一覧にも、型番の名前で出る（モーダルの後ろで、もう新しくなっている）
  await shown.getByRole('button', { name: '閉じる' }).click()
  await expect(defSection(page).getByRole('link', { name: 'E2E-100' })).toHaveCount(1)
})

test('直すと、内容が変わる。閉じると図に 1 度で戻り、「戻る」でモーダルが開き直さない', async ({ page, signIn }) => {
  await signIn(page)
  const { id } = await createDefinition(page, { name: '直す前の名前' })
  const placeId = await createPlace(page, '居間')
  const diagramId = await firstDiagram(page, placeId)
  // 配置図から、帯の「結線図」で結線図へ（「戻る」の行き先を、アプリの中の配置図にする）
  await page.goto(`/places/${placeId}/plan`)
  await viewLink(page, '結線図').click()
  const diagramPath = new RegExp(`/places/${placeId}/diagrams/${diagramId}$`)
  await expect(page).toHaveURL(diagramPath)

  const shown = await openDefinition(page, '直す前の名前')
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${id}$`))
  await shown.getByRole('link', { name: '変更する' }).click()
  const form = dialog(page, '定義を変更')
  await expect(form).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`\\?m=def-edit:${id}$`))
  await form.getByLabel('製品名').fill('直した後の名前')
  await form.getByRole('button', { name: 'ポート 2 を消す' }).click()
  await form.getByRole('button', { name: '保存する' }).click()

  const after = dialog(page, '直した後の名前')
  await expect(after).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`\\?m=def:${id}$`))
  await expect(after.getByRole('table').getByRole('row')).toHaveCount(2) // 見出し + ポート 1 行
  await expect(after.getByRole('cell', { name: 'HDMI 1' })).toBeVisible()
  await expect(after.getByRole('cell', { name: 'LAN', exact: true })).toHaveCount(0)

  // × で 1 度閉じると、図。後ろの一覧は新しい名前
  await after.getByRole('button', { name: '閉じる' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(diagramPath)
  await expect(defSection(page).getByRole('link', { name: '直した後の名前', exact: true })).toBeVisible()
  // 「戻る」は、モーダルを開く前のページ（配置図）へ。モーダルは開き直さない
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/plan(/\\d+)?$`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('入力の誤りが、欄に出る', async ({ page, signIn }) => {
  await signIn(page)
  const placeId = await createPlace(page, '居間')
  await page.goto(`/places/${placeId}`)
  await (await openDefinitions(page)).getByRole('button', { name: '新しく登録する' }).click()
  const form = dialog(page, '定義を登録')

  // 型番と製品名の両方が空
  await form.getByRole('button', { name: '登録する' }).click()
  await expect(form.getByLabel('製品名')).toHaveAccessibleDescription(/型番か製品名の、どちらかを入れてください/)
  await expect(form.getByText('型番か製品名の、どちらかを入れてください')).toBeVisible()

  // 購入のリンクが、リンクの形でない
  await form.getByLabel('製品名').fill('誤りのある機器')
  await form.getByLabel('購入のリンク').fill('javascript:alert(1)')
  await form.getByRole('button', { name: '登録する' }).click()
  await expect(form.getByLabel('購入のリンク')).toHaveAccessibleDescription(/https:\/\/ で始まる URL を入れてください/)
  await expect(form.getByText('http:// か https:// で始まる URL を入れてください')).toBeVisible()
  await expect(page).toHaveURL(/\?m=def-new$/)

  // 書きかけなので、閉じる前に確かめる。捨てて閉じると、一覧は空のまま
  await form.getByRole('button', { name: '閉じる' }).click()
  await form.getByRole('button', { name: '書きかけを捨てて閉じる' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(defSection(page).getByText(EMPTY)).toBeVisible()
})

test('消す', async ({ page, signIn }) => {
  await signIn(page)
  await createDefinition(page, { name: '消す機器' })
  const placeId = await createPlace(page, '居間')
  const diagramId = await firstDiagram(page, placeId)
  await page.goto(`/places/${placeId}`)

  const shown = await openDefinition(page, '消す機器')
  await shown.getByRole('button', { name: '定義を消す' }).click()
  await expect(shown.getByText('この定義を消します。元に戻せません')).toBeVisible()
  await shown.getByRole('button', { name: '削除を確定する' }).click()

  // モーダルは閉じ、知らせは後ろの「足す」に出る
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${diagramId}$`))
  await expect(defSection(page).getByRole('status')).toHaveText('「消す機器」を消しました')
  await expect(defSection(page).getByText(EMPTY)).toBeVisible()
  await expect(defSection(page).getByRole('link', { name: '消す機器' })).toHaveCount(0)
})

test('古い URL（/definitions/{id}）を直接開くと、最後の図の上に、内容のモーダル', async ({ page, context, signIn }) => {
  await signIn(page)
  const { id } = await createDefinition(page, { name: '直接開く機器' })
  const placeId = await createPlace(page, '居間')
  const diagramId = await firstDiagram(page, placeId)
  const path = `/definitions/${id}`

  await page.goto(path)
  await expect(dialog(page, '直接開く機器')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${diagramId}\\?m=def:${id}$`))
  // 後ろは図の画面（パネルのタブがある。幅 390 では、閉じたパネルは描かれないので、下の帯のタブで確かめる）
  await expect(panelTabs(page)).toBeAttached()

  // 「探す」の古い URL は、「足す」のタブを開く
  await page.goto('/catalog')
  await expect(panelTab(page, '足す')).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(new RegExp(`/places/${placeId}/diagrams/${diagramId}$`))

  // id が正の整数でなければ、「ページが見つかりません」
  await page.goto('/definitions/abc')
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible()

  // 鍵が無い（Cookie を消す）ときに同じパスを開くと、案内の画面。パスは変わらない
  const saved = await context.cookies()
  await context.clearCookies()
  try {
    await page.goto(path)
    await expect(startButton(page)).toBeVisible()
    await expect(dialog(page, '直接開く機器')).toHaveCount(0)
    expect(new URL(page.url()).pathname).toBe(path)
  } finally {
    // 後片付け（退会）のために、失敗しても鍵を戻す
    await context.addCookies(saved)
  }
})

test('幅 390：「足す」の行は、題名を 2 行で切り（3 行目は見えない）、題名・「更新があります」・置くボタンの押せる範囲は 44 px 以上で、重ならない', async ({ page, other, admin, signIn }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '幅 390 だけ')
  await signIn(page)
  const long = `とても長い名前の多機能ドッキングステーション 前面 USB 付き 縦置きスタンド対応 壁掛け金具付き 予備の電源アダプタ同梱 ${testInfo.line}`
  await createDefinition(page, { name: long })
  // 更新のある写し（ほかの人の公開中の定義を取り込み、相手が直す。直すと確認待ちに戻るので、もう一度、公開する）
  await other.signIn()
  await admin.signIn()
  const hub = `更新のあるハブ ${testInfo.line}`
  const src = await createDefinition(other.page, { name: hub })
  await publishByAdmin(other.page, admin.page, src.id)
  expect((await page.request.post(`/api/definitions/${src.id}/copy`, { headers: HEADERS })).status()).toBe(201)
  const before = await getDefinition(other.page, src.id)
  await updateDefinition(other.page, src.id, before.version, { name: `${hub} 新` })
  await publishByAdmin(other.page, admin.page, src.id)
  const placeId = await createPlace(page, '居間')
  await page.goto(`/places/${placeId}`)
  await openDefinitions(page)

  // 長い題名は 2 行で切る：リンクの中身の高さは、2 行ぶん（余白で 3 行目が覗かない）
  const longLink = defRow(page, long).getByRole('link', { name: long, exact: true })
  const lines = await longLink.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))
  expect(lines).toBeGreaterThan(1.9)
  expect(lines).toBeLessThan(2.1)
  await expectTouchHeight(longLink)

  // 更新のある行：題名、札、置くボタンの押せる範囲
  const row = defRow(page, hub)
  const title = row.getByRole('link', { name: hub, exact: true })
  const update = row.getByRole('link', { name: `${hub}に更新があります。差分を確かめる`, exact: true })
  const place = row.getByRole('button', { name: `${hub}を置く`, exact: true })
  await expectTouchHeight(title)
  await expectTouchHeight(update)
  await expectTouchHeight(place)
  const t = (await title.boundingBox())!
  const u = (await update.boundingBox())!
  const p = (await place.boundingBox())!
  // 題名の真ん中 → 題名。札の上下の端から 4 px 外 → 札。置くボタンの真ん中 → 置くボタン
  expect(await hitsAt(title, { x: Math.min(t.width / 2, 20), y: t.height / 2 }, title)).toBe(true)
  expect(await hitsAt(update, { x: u.width / 2, y: -4 }, update)).toBe(true)
  expect(await hitsAt(update, { x: u.width / 2, y: u.height + 4 }, update)).toBe(true)
  expect(await hitsAt(place, { x: p.width / 2, y: p.height / 2 }, place)).toBe(true)
  // 題名のすぐ下（札の押せる範囲との間）は、札でなく題名か、どちらでもない。札の真ん中は札
  expect(await hitsAt(title, { x: Math.min(t.width / 2, 20), y: t.height + 2 }, update)).toBe(false)
  expect(await hitsAt(update, { x: u.width / 2, y: u.height / 2 }, title)).toBe(false)

  // 探すの行の題名も、押せる範囲が 44 px 以上
  const section = await openCatalog(page)
  await section.getByRole('searchbox', { name: '探す言葉' }).fill(hub)
  await section.getByRole('button', { name: '探す', exact: true }).click()
  await expectTouchHeight(catalogSection(page).getByRole('link', { name: `${hub} 新`, exact: true }))
  await expect(defSection(page)).toBeAttached()
})
