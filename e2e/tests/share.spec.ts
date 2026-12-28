import type { Browser, Page, TestInfo } from '@playwright/test'
import {
  test,
  expect,
  addItem,
  connect,
  createDefinition,
  createFurniture,
  createPlace,
  createRoom,
  getGraph,
  placeItem,
  portOf,
  type DefinitionOver,
} from './fixtures'
import { banner, box, centerIn, closeSheet, detailPane, diagram, expectDetailShown, listPane, openPlacesModal, openTab, showFrame, takenPort, viewLink, waitFitted } from './flow'

// 公開リンク（設計書 5.19）。持ち主が場所のモーダルで作り、鍵のない新しいブラウザで、読み取り専用の画面を開く

const PC: DefinitionOver = {
  name: 'PC',
  width_cm: 45,
  depth_cm: 20,
  ports: [
    { label: 'HDMI 出力', shape: 'hdmi', gender: 'female', standard: '', direction: 'out' },
    { label: 'LAN', shape: 'rj45', gender: 'female', standard: '' },
  ],
}
const MONITOR: DefinitionOver = {
  name: 'モニター',
  width_cm: 60,
  depth_cm: 20,
  ports: [{ label: 'HDMI 入力', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' }],
}

// 画面の文（web/src/shared/SharedShell.tsx の INVALID_TEXT と同じ）
const INVALID_TEXT = 'このリンクは、無効になったか、まちがっています'

const plan = (page: Page) => page.getByRole('region', { name: '配置図', exact: true })
const chosen = (page: Page) => page.getByRole('region', { name: '選んだもの' })

// 外へのリンク（同じオリジンでない a[href]）は、図のライブラリの表示「React Flow」の 1 つだけ（行き先は reactflow.dev）。
// 参照元を送らない指定（meta referrer）が same-origin（設計書 5.19。合言葉の入った URL を、外へ漏らさない）
async function expectOnlyLibraryLink(page: Page) {
  const external = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => a.origin !== location.origin).map((a) => a.hostname),
  )
  expect(external).toEqual(['reactflow.dev'])
  expect(await page.evaluate(() => document.querySelector('meta[name=referrer]')?.getAttribute('content'))).toBe('same-origin')
}

// 鍵（Cookie）の無い、新しいブラウザの文脈（1 人目と同じ幅）
async function freshPage(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport, isMobile, hasTouch, userAgent, serviceWorkers } = testInfo.project.use
  const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, userAgent, serviceWorkers })
  return { context, page: await context.newPage() }
}

test('公開リンク：場所のモーダルで作る → 鍵のないブラウザで、読み取り専用の結線図と配置図 → 無効にすると開けない', async ({ page, signIn, browser }, testInfo) => {
  await signIn(page)
  const [pcDef, monitorDef] = await Promise.all([PC, MONITOR].map((d) => createDefinition(page, d)))
  const placeId = await createPlace(page, '実家')
  const pc = await addItem(page, placeId, { definition_id: pcDef.id, x: 0, y: 0 })
  const monitor = await addItem(page, placeId, { definition_id: monitorDef.id, x: 400, y: 0 })
  expect((await connect(page, placeId, portOf(pc, 'HDMI 出力'), portOf(monitor, 'HDMI 入力'))).status).toBe(201)
  const roomId = await createRoom(page, placeId, '書斎', 400, 300)
  await createFurniture(page, roomId, { name: '机', x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })
  await placeItem(page, pc.item.id, { room_id: roomId, x_cm: 100, y_cm: 150 })
  await placeItem(page, monitor.item.id, { room_id: roomId, x_cm: 250, y_cm: 150 })
  // 利用者には、はじめから「自宅」の場所がある。公開するのは、名前の違う「実家」
  // 汎用のケーブルがはさまることがあるので、実物の数は、場所の内容から数える
  const count = (await getGraph(page, placeId)).items.length

  // 持ち主：場所のモーダルの、場所の行で作る → URL が出る。写すと、クリップボードに URL
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`/places/${placeId}`)
  await expect(diagram(page).getByRole('group', { name: /^(機器|ケーブル|アダプタ): / })).toHaveCount(count)
  const modal = await openPlacesModal(page)
  await modal.getByRole('button', { name: '実家の公開リンクを作る' }).click()
  const urlBox = modal.getByRole('textbox', { name: '実家の公開リンク' })
  await expect(urlBox).toHaveValue(/\/s\/[A-Za-z0-9_-]{32}$/)
  const url = await urlBox.inputValue()
  await modal.getByRole('button', { name: '実家の公開リンクを写す' }).click()
  await expect(modal.getByRole('status').filter({ hasText: '写しました' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
  const path = new URL(url).pathname

  // 鍵のない新しいブラウザで開く。GET 以外の要求と、鍵を使う API（/api/me など）への要求を数える
  const guest = await freshPage(browser, testInfo)
  try {
    const g = guest.page
    const requests: { method: string; path: string }[] = []
    g.on('request', (r) => requests.push({ method: r.method(), path: new URL(r.url()).pathname }))
    await g.goto(path)

    // 箱と線が見える。帯に「読み取り専用」、☰ は無い。案内の画面（はじめる）は出ない
    const frame = diagram(g)
    await expect(frame.getByRole('group', { name: /^(機器|ケーブル|アダプタ): / })).toHaveCount(count)
    await expect(frame.getByRole('group', { name: / — / }).first()).toBeAttached()
    await waitFitted(frame)
    await expect(banner(g)).toContainText('読み取り専用')
    await expect(banner(g).getByRole('button', { name: 'メニュー' })).toHaveCount(0)
    await expect(g.getByRole('button', { name: 'はじめる' })).toHaveCount(0)
    await expect(g.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
    await expect(g).toHaveTitle('実家')

    await expectOnlyLibraryLink(g)

    // 一覧に、足すための入力が無い
    await openTab(g, '一覧')
    await expect(listPane(g).getByRole('combobox', { name: '足す' })).toHaveCount(0)

    // 箱を選ぶと、詳細が出る（名前の欄は無い）
    await closeSheet(g)
    await showFrame(frame)
    const pcBox = box(g, '機器: PC')
    await centerIn(frame, pcBox)
    await pcBox.getByText('PC', { exact: true }).click()
    await expectDetailShown(g)
    await expect(chosen(g).getByRole('heading', { name: '機器 PC' })).toBeVisible()
    await expect(detailPane(g).getByRole('textbox')).toHaveCount(0)

    // つながっている端子は「禁止」の形にせず、押すと、その箱が選ばれる
    // （選んだ箱は、図の真ん中へ寄せられるので、先に全体を収めて、もう 1 つの箱も図の中に見せる）
    await closeSheet(g)
    await frame.getByRole('button', { name: '全体を収める' }).click()
    const taken = takenPort(box(g, '機器: モニター'), 'HDMI 入力')
    expect(await taken.evaluate((el) => getComputedStyle(el).cursor)).not.toBe('not-allowed')
    const at = await centerIn(frame, taken)
    await g.mouse.click(at.x, at.y)
    await expect(chosen(g).getByRole('heading', { name: '機器 モニター' })).toBeVisible()

    // 配置図へ切り替える（部屋が 1 つなので、その部屋）。家具と実物が見える
    await closeSheet(g)
    await viewLink(g, '配置図').click()
    await expect(g).toHaveURL(new RegExp(`${path}/plan/${roomId}$`))
    await expect(plan(g).getByRole('group', { name: '家具: 机', exact: true })).toBeVisible()
    await expect(plan(g).getByRole('group', { name: /^実物: / })).toHaveCount(2)
    await waitFitted(plan(g))
    await expectOnlyLibraryLink(g)

    // ここまでに、GET 以外の要求は 0。API は、公開の読み（/api/shared/…）だけ（/api/me は 0）
    expect(requests.filter((r) => r.method !== 'GET')).toEqual([])
    expect(requests.filter((r) => r.path === '/api/me')).toEqual([])
    const apis = [...new Set(requests.filter((r) => r.path.startsWith('/api/')).map((r) => r.path))]
    expect(apis).toEqual([`/api/shared/${path.slice('/s/'.length)}`])

    // 持ち主が無効にする → 読み込み直すと「このリンクは、無効になったか…」
    await modal.getByRole('button', { name: '実家の公開リンクを無効にする' }).click()
    await modal.getByRole('group', { name: '実家の公開リンクを無効にする' }).getByRole('button', { name: '無効にする' }).click()
    await expect(modal.getByRole('button', { name: '実家の公開リンクを作る' })).toBeVisible()
    await g.reload()
    await expect(g.getByRole('alert')).toHaveText(INVALID_TEXT)
    await g.goto(path)
    await expect(g.getByRole('alert')).toHaveText(INVALID_TEXT)
  } finally {
    await guest.context.close()
  }
})
