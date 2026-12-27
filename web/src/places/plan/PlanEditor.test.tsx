import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { furnitureOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { Graph } from '../types'
import PlanPage from './PlanPage'

beforeAll(() => {
  // jsdom には ResizeObserver が無い（配置図の React Flow が、箱の大きさを測るのに使う）
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

const renderAt = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id/plan" element={<PlanPage />} />
      <Route path="/places/:id/plan/:roomId" element={<PlanPage />} />
    </Routes>,
    { route, me: signedIn },
  )

// 書斎（部屋 4）と居間（部屋 5）。書斎に机（家具 8）と、PC（実物 1）が机の上 (100, 80)。モニター（実物 2）は置いていない
const full = (): Graph =>
  graphOf({
    rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間' })],
    furniture: [furnitureOf({ id: 8, room_id: 4 })],
    items: [itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }), itemOf({ id: 2, definition_id: 2, name: 'モニター' })],
  })

// 図の箱を、キーボードで選ぶ（Enter）
async function pick(container: HTMLElement, nodeId: string) {
  const node = await waitFor(() => {
    const n = container.querySelector<HTMLElement>(`.react-flow__node[data-id="${nodeId}"]`)
    expect(n).not.toBeNull()
    return n!
  })
  node.focus()
  fireEvent.keyDown(node, { key: 'Enter' })
  return screen.findByRole('region', { name: '選んだもの' })
}

const ROOM_GONE = '部屋が見つかりません。ほかの画面で消された可能性があります'

const sidePanel = () => screen.getByRole('complementary', { name: 'パネル' })
const tab = (name: string) => within(sidePanel()).getByRole('tab', { name })
const shownTab = () => within(sidePanel()).getByRole('tabpanel')
// 広い幅の、パネルの下の段（詳細）
const detail = () => within(sidePanel()).getByRole('region', { name: '詳細' })
const roomButton = () => screen.getByRole('button', { name: /^部屋を選ぶ/ })
// 帯の部屋のメニューを開いて、部屋のリンクを返す（閉じるときは Esc）
async function roomLinks(r: { user: { click: (e: Element) => Promise<void> } }) {
  if (roomButton().getAttribute('aria-expanded') !== 'true') await r.user.click(roomButton())
  return within(screen.getByRole('list', { name: '部屋を選ぶ' })).getAllByRole('link')
}
async function chooseRoom(r: { user: { click: (e: Element) => Promise<void> } }, name: string) {
  const link = (await roomLinks(r)).find((l) => l.textContent === name)
  if (!link) throw new Error(`部屋のリンクがありません: ${name}`)
  await r.user.click(link)
}
// 図の枠の知らせ（1 つの領域の中に、文が並ぶ）
const planNotice = () => within(screen.getByRole('group', { name: '配置図の知らせ' }))
async function openTab(r: { user: { click: (e: Element) => Promise<void> } }, name: string) {
  await r.user.click(tab(name))
  expect(tab(name)).toHaveAttribute('aria-selected', 'true')
}
const nodeOf = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)

const graphCalls = (calls: { key: string }[]) => calls.filter((c) => c.key === 'GET /api/places/1/graph').length

describe('PlanEditor', () => {
  test('家具を消す → 取り直し、選択が消える（パネルが閉じる）', async () => {
    let deleted = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(deleted ? { ...full(), furniture: [] } : full()),
      'DELETE /api/furniture/8': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderAt('/places/1/plan/4')
    const panel = await pick(r.container, 'furniture-8')
    expect(within(panel).getByRole('heading', { name: '家具 机' })).toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '家具を消す' }))
    await r.user.click(within(panel).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
    await waitFor(() => expect(r.container.querySelector('.react-flow__node[data-id="furniture-8"]')).toBeNull())
    expect(graphCalls(calls)).toBe(2)
    // 欄の中にあったフォーカスは、何も選んでいないときの文へ移る（行き場を失わない）
    await waitFor(() => expect(screen.getByText('図の中の家具か実物を選んでください').closest('p')).toHaveFocus())
  })

  test('別のタブで消された実物を回す（404）→ 文を出して取り直し、選択が消える', async () => {
    let gone = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), items: [full().items[1]] } : full()),
      'PUT /api/items/1/placement': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan/4')
    const panel = await pick(r.container, 'item-1')
    await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
    expect(await screen.findByText('見つかりません。ほかの画面で消された可能性があります')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
    expect(graphCalls(calls)).toBe(2)
    expect(r.path()).toBe('/places/1/plan/4')
  })

  test('部屋そのものが別のタブで消されていた（404）→ 理由の文を出して、配置図の入口へ（残った部屋へ）', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : full()),
      'POST /api/rooms/4/furniture': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    await r.user.type(screen.getByLabelText('家具の名前'), '棚')
    await r.user.type(screen.getByLabelText('幅（cm）'), '80')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '40')
    await r.user.click(within(screen.getByRole('region', { name: '家具を足す' })).getByRole('button', { name: '家具を足す' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(roomButton()).toHaveTextContent('居間')
    expect(planNotice().getByRole('alert')).toHaveTextContent(ROOM_GONE)
  })

  test('実物を回すときに部屋が消されていた（422 room_id）→ 理由の文を出して、入口へ。部屋が残っていなければ、「まだありません」と「部屋を作る」と文', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? graphOf({ items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] }) : full()),
      'PUT /api/items/1/placement': () => {
        gone = true
        return failure(422, 'VALIDATION', { room_id: 'この場所の部屋を選んでください' })
      },
    })
    const r = renderAt('/places/1/plan/4')
    const panel = await pick(r.container, 'item-1')
    await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan'))
    expect(await screen.findByText('まだありません')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '部屋を作る' })).toHaveAttribute('aria-haspopup', 'dialog')
    expect(planNotice().getByRole('alert')).toHaveTextContent(ROOM_GONE)
  })

  test('理由の文は、部屋を切り替えたら消え、戻っても出ない', async () => {
    let gone = false
    const three = () => ({ ...full(), rooms: [...full().rooms, roomOf({ id: 6, name: '寝室' })] })
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...three(), rooms: three().rooms.slice(1), furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : three()),
      'DELETE /api/furniture/8': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan/4')
    const panel = await pick(r.container, 'furniture-8')
    await r.user.click(within(panel).getByRole('button', { name: '家具を消す' }))
    await r.user.click(within(panel).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(await screen.findByText(ROOM_GONE)).toBeInTheDocument()
    await chooseRoom(r, '寝室')
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/6'))
    expect(screen.queryByText(ROOM_GONE)).not.toBeInTheDocument()
    await chooseRoom(r, '居間')
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(screen.queryByText(ROOM_GONE)).not.toBeInTheDocument()
  })

  test('送っている最中に、もう一度押しても、1 回しか送らない', async () => {
    let release: (r: Response) => void = () => {}
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(full()),
      'PUT /api/items/1/placement': () => new Promise<Response>((resolve) => (release = resolve)),
    })
    const r = renderAt('/places/1/plan/4')
    const panel = await pick(r.container, 'item-1')
    const button = within(panel).getByRole('button', { name: '90 度回す' })
    await r.user.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
    await r.user.click(button)
    await r.user.click(within(panel).getByRole('button', { name: '部屋から外す' }))
    expect(calls.filter((c) => c.key.startsWith('PUT ')).map((c) => c.key)).toEqual(['PUT /api/items/1/placement'])
    release(json({ item: { ...full().items[0], rotation: 90 } }))
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'))
  })

  test('上の段のタブは「一覧」「足す」（はじめは「一覧」。「管理」のタブは無い）。何も選んでいないとき、詳細は空（部屋の名前と大きさを出さない。案内は読み上げだけ）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    expect(within(sidePanel()).getAllByRole('tab').map((t) => t.textContent)).toEqual(['一覧', '足す'])
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    expect(within(detail()).queryByRole('heading')).not.toBeInTheDocument()
    expect(within(detail()).queryByText(/400 × 300/)).not.toBeInTheDocument()
    expect(within(detail()).getByText('図の中の家具か実物を選んでください')).toHaveClass('visually-hidden')
    expect(detail().textContent).toBe('図の中の家具か実物を選んでください')
  })

  test('「一覧」：置いてあるもの、ケーブル、別の部屋へ。広い画面で行の名前を押すと、詳細に出て、焦点は行のボタンに残る（上の段は「一覧」のまま）。図でも選ばれる。もう一度押しても選んだまま', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '一覧')
    const list = shownTab()
    expect(within(list).getByRole('heading', { name: '置いてあるもの' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: 'ケーブル' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: '別の部屋へ' })).toBeInTheDocument()
    await r.user.click(within(list).getByRole('button', { name: 'PC' }))
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    await within(within(detail()).getByRole('region', { name: '選んだもの' })).findByRole('heading', { name: '機器 PC' })
    await waitFor(() => expect(nodeOf(r.container, 'item-1')).toHaveClass('selected'))
    expect(within(list).getByRole('button', { name: 'PC' })).toHaveAttribute('aria-current', 'true')
    expect(within(list).getByRole('button', { name: 'PC' })).toHaveFocus()
    await r.user.click(within(list).getByRole('button', { name: 'PC' }))
    expect(within(list).getByRole('button', { name: 'PC' })).toHaveAttribute('aria-current', 'true')
    expect(within(within(detail()).getByRole('region', { name: '選んだもの' })).getByRole('heading', { name: '機器 PC' })).toBeInTheDocument()
  })

  test('狭い画面：一覧で名前を押すと、「詳細」のタブに切り替わって開き、見出しへフォーカス', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    // 狭い画面のタブは、下の帯にある（パネルの外）
    const barTab = (name: string) => screen.getByRole('tab', { name })
    await r.user.click(barTab('一覧'))
    expect(barTab('一覧')).toHaveAttribute('aria-selected', 'true')
    await r.user.click(within(screen.getByRole('tabpanel', { name: '一覧' })).getByRole('button', { name: 'PC' }))
    expect(barTab('詳細')).toHaveAttribute('aria-selected', 'true')
    const panel = within(screen.getByRole('tabpanel', { name: '詳細' })).getByRole('region', { name: '選んだもの' })
    expect(panel).toBeVisible()
    const heading = within(panel).getByRole('heading', { name: '機器 PC' })
    await waitFor(() => expect(heading).toHaveFocus())
  })

  test('「足す」のタブを開いたまま、図で家具を選ぶと、詳細に出る（上の段は「足す」のまま）。選ぶのをやめると、詳細は空', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    const panel = await pick(r.container, 'furniture-8')
    expect(detail()).toContainElement(panel)
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(within(panel).getByRole('heading', { name: '家具 机' })).toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '選ぶのをやめる' }))
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(within(detail()).queryByRole('heading')).not.toBeInTheDocument()
    expect(screen.getByText('図の中の家具か実物を選んでください').closest('p')).toHaveFocus()
  })

  test('選んでいる箱を、たたんだ状態から押し直すと、開いて詳細に出る（上の段のタブは変えない）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await pick(r.container, 'item-1')
    await openTab(r, '足す')
    await r.user.click(within(sidePanel()).getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    fireEvent.click(nodeOf(r.container, 'item-1')!)
    expect(within(detail()).getByRole('region', { name: '選んだもの' })).toBeVisible()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
  })

  test('「足す」：家具を足す → 部屋の真ん中に足し、取り直す。足した家具が選ばれて詳細に出る（上の段は「足す」のまま）。足す欄は空に戻る', async () => {
    let added = false
    const shelf = furnitureOf({ id: 9, room_id: 4, name: '棚', x_cm: 160, y_cm: 130, width_cm: 80, depth_cm: 40 })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(added ? { ...full(), furniture: [...full().furniture, shelf] } : full()),
      'POST /api/rooms/4/furniture': () => {
        added = true
        return json({ furniture: shelf }, 201)
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    const form = screen.getByRole('region', { name: '家具を足す' })
    await r.user.type(within(form).getByLabelText('家具の名前'), '棚')
    await r.user.type(within(form).getByLabelText('幅（cm）'), '80')
    await r.user.type(within(form).getByLabelText('奥行き（cm）'), '40')
    await r.user.click(within(form).getByRole('button', { name: '家具を足す' }))
    await waitFor(() => expect(nodeOf(r.container, 'furniture-9')).not.toBeNull())
    expect(calls.find((c) => c.key === 'POST /api/rooms/4/furniture')?.body).toEqual({ name: '棚', x_cm: 160, y_cm: 130, width_cm: 80, depth_cm: 40 })
    const heading = await within(detail()).findByRole('heading', { name: '家具 棚' })
    await waitFor(() => expect(heading).toHaveFocus())
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(nodeOf(r.container, 'furniture-9')).toHaveClass('selected'))
    expect(within(screen.getByRole('region', { name: '家具を足す' })).getByLabelText('家具の名前')).toHaveValue('')
  })

  test('「足す」：「置く」→ 置いて取り直す。図に箱が現れ、置けるものから消える。置いた実物が選ばれて詳細に出る', async () => {
    let placed = false
    stubApi({
      'GET /api/places/1/graph': () =>
        json(placed ? { ...full(), items: [full().items[0], itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 200, plan_y_cm: 150 })] } : full()),
      'PUT /api/items/2/placement': () => {
        placed = true
        return json({ item: itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 200, plan_y_cm: 150 }) })
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    await r.user.click(screen.getByRole('button', { name: 'モニターを置く' }))
    await waitFor(() => expect(nodeOf(r.container, 'item-2')).not.toBeNull())
    expect(await within(detail()).findByRole('heading', { name: '機器 モニター' })).toBeInTheDocument()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByText('置けるものは、ありません')).toBeInTheDocument()
  })

  test('「足す」の並び：家具を足す、定義から置く、探して取り込む、置けるもの', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()), 'GET /api/definitions': () => json({ definitions: [] }) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    const names = within(shownTab())
      .getAllByRole('region')
      .map((el) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent)
    expect(names).toEqual(['家具を足す', '定義から置く', '探して取り込む', '置けるもの'])
  })

  test('「定義から置く」→ placement つきで作り（いまの部屋の真ん中、向き 0、高さなし。結線図には載せない）、取り直す。図に箱が現れ、選ばれて詳細に出る', async () => {
    let created = false
    const made = itemOf({ id: 7, definition_id: 2, room_id: 4, plan_x_cm: 200, plan_y_cm: 150 })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(created ? { ...full(), items: [...full().items, made] } : full()),
      'GET /api/definitions': () =>
        json({
          definitions: [
            summaryOf({ id: 2, maker: 'メーカー', model: 'MON-27', name: 'モニター' }),
            summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル' }),
          ],
        }),
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places/1/items': () => {
        created = true
        return json({ item: made, definition: monitorDefinition() }, 201)
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    const section = screen.getByRole('region', { name: '定義から置く' })
    // ケーブルには、置くボタンを出さない（理由の文）
    expect(await within(section).findByText('ケーブルは、部屋には置けません')).toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: 'HDMI ケーブルを置く' })).not.toBeInTheDocument()
    await r.user.click(within(section).getByRole('button', { name: 'メーカー MON-27 モニターを置く' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/places/1/items'))
    // 書斎は 400 × 300。真ん中は (200, 150)
    expect(calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toEqual({
      definition_id: 2,
      name: null,
      placement: { room_id: 4, x_cm: 200, y_cm: 150, rotation: 0, height_cm: null },
    })
    await waitFor(() => expect(nodeOf(r.container, 'item-7')).not.toBeNull())
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(await within(detail()).findByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
  })

  test('「定義から置く」が 409 TOO_MANY → 「この場所の実物は 300 個までです」（家具の文ではない）', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(full()),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 2, maker: 'メーカー', model: 'MON-27', name: 'モニター' })] }),
      'POST /api/places/1/items': () => failure(409, 'TOO_MANY'),
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    const section = screen.getByRole('region', { name: '定義から置く' })
    await r.user.click(await within(section).findByRole('button', { name: 'メーカー MON-27 モニターを置く' }))
    expect(await within(section).findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
  })

  test('「定義から置く」で部屋が消されていた（422 room_id）→ 取り直して、入口へ移り、理由の文', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : full()),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 2, maker: 'メーカー', model: 'MON-27', name: 'モニター' })] }),
      'POST /api/places/1/items': () => {
        gone = true
        return failure(422, 'VALIDATION', { room_id: 'この場所の部屋を選んでください' })
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '足す')
    await r.user.click(await within(screen.getByRole('region', { name: '定義から置く' })).findByRole('button', { name: 'メーカー MON-27 モニターを置く' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(await planNotice().findByText(ROOM_GONE)).toBeInTheDocument()
  })

  test('位置の保存のときに部屋が消されていた（404）→ 入口へ移り、理由の文', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : full()),
      'PUT /api/rooms/4/layout': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan/4')
    const node = await waitFor(() => {
      const n = nodeOf(r.container, 'item-1')
      expect(n).not.toBeNull()
      return n!
    })
    // 選んで、矢印キーで動かす（指やマウスで動かしたのと同じく、動き終えたら保存する）
    node.focus()
    fireEvent.keyDown(node, { key: 'Enter' })
    await waitFor(() => expect(node).toHaveClass('selected'))
    for (let i = 0; i < 4; i++) fireEvent.keyDown(node, { key: 'ArrowRight' })
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'), { timeout: 3000 })
    expect(await waitFor(() => planNotice().getByRole('alert'))).toHaveTextContent(ROOM_GONE)
  })

  test('位置を保存できなかった（部屋は残っている）→ 図の枠の知らせ。図は、そのまま', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(full()),
      'PUT /api/rooms/4/layout': () => failure(500, 'SERVER_ERROR'),
    })
    const r = renderAt('/places/1/plan/4')
    const node = await waitFor(() => {
      const n = nodeOf(r.container, 'item-1')
      expect(n).not.toBeNull()
      return n!
    })
    node.focus()
    fireEvent.keyDown(node, { key: 'Enter' })
    await waitFor(() => expect(node).toHaveClass('selected'))
    for (let i = 0; i < 4; i++) fireEvent.keyDown(node, { key: 'ArrowRight' })
    expect(await waitFor(() => planNotice().getByRole('alert'), { timeout: 3000 })).toHaveTextContent('位置を保存できませんでした')
    expect(r.path()).toBe('/places/1/plan/4')
    expect(screen.getByRole('region', { name: '配置図' }).closest('.workspace-frame')).not.toBeNull()
  })

  test('移ってきた理由の文と、位置を保存できなかった文は、1 つの知らせの領域に並ぶ', async () => {
    let gone = false
    const after = () => ({ ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC', room_id: 5, plan_x_cm: 100, plan_y_cm: 80 }), full().items[1]] })
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? after() : full()),
      'DELETE /api/furniture/8': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
      'PUT /api/rooms/5/layout': () => failure(500, 'SERVER_ERROR'),
    })
    const r = renderAt('/places/1/plan/4')
    // 家具を消すときに、部屋が消されていた（404）→ 入口から、残った部屋へ移り、理由の文
    const panel = await pick(r.container, 'furniture-8')
    await r.user.click(within(panel).getByRole('button', { name: '家具を消す' }))
    await r.user.click(within(panel).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    const node = await waitFor(() => {
      const n = nodeOf(r.container, 'item-1')
      expect(n).not.toBeNull()
      return n!
    })
    node.focus()
    fireEvent.keyDown(node, { key: 'Enter' })
    await waitFor(() => expect(node).toHaveClass('selected'))
    for (let i = 0; i < 4; i++) fireEvent.keyDown(node, { key: 'ArrowRight' })
    await waitFor(() => expect(planNotice().getAllByRole('alert')).toHaveLength(2), { timeout: 3000 })
    expect(planNotice().getAllByRole('alert').map((a) => a.textContent)).toEqual([ROOM_GONE, '位置を保存できませんでした'])
  })

  describe('家具を回す', () => {
    // 書斎（部屋 4、400 × 300）に机（家具 8、(50, 50) 120 × 60）。机の上に PC（実物 1、(80, 70)）とルーター（実物 3、(150, 100)）。
    // モニター（実物 2）は床 (350, 250)
    const desk = (over: Partial<Graph> = {}): Graph =>
      graphOf({
        rooms: [roomOf({ id: 4 })],
        furniture: [furnitureOf({ id: 8, room_id: 4 })],
        items: [
          itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 80, plan_y_cm: 70 }),
          itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 350, plan_y_cm: 250 }),
          itemOf({ id: 3, name: 'ルーター', room_id: 4, plan_x_cm: 150, plan_y_cm: 100, rotation: 270 }),
        ],
        ...over,
      })
    const layoutPuts = (calls: { key: string; body: unknown }[]) => calls.filter((c) => c.key === 'PUT /api/rooms/4/layout').map((c) => c.body)
    const ROTATED = {
      // 机 → (80, 20) 60 × 120。PC：u = 30、v = 20 → (120, 50)。ルーター：u = 100、v = 50 → (90, 120)、向き 270 → 0
      furniture: [{ id: 8, x_cm: 80, y_cm: 20, width_cm: 60, depth_cm: 120 }],
      items: [
        { id: 1, x_cm: 120, y_cm: 50, rotation: 90 },
        { id: 3, x_cm: 90, y_cm: 120, rotation: 0 },
      ],
    }

    test('家具を選ぶと「90 度回す」と、上の実物の数。押すと、机と上の実物を 1 回の PUT で送る（床の実物は送らない）。家具は選ばれたまま', async () => {
      const calls = stubApi({ 'GET /api/places/1/graph': () => json(desk()), 'PUT /api/rooms/4/layout': () => json({ ok: true }) })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      const button = within(panel).getByRole('button', { name: '90 度回す' })
      expect(within(panel).getByText('上に載っている実物（2 個）も、一緒に回ります')).toBeInTheDocument()
      expect(button).toHaveAccessibleDescription('上に載っている実物（2 個）も、一緒に回ります')
      // キーボードで押せる
      button.focus()
      await r.user.keyboard('{Enter}')
      await waitFor(() => expect(layoutPuts(calls)).toHaveLength(1))
      expect(layoutPuts(calls)[0]).toEqual(ROTATED)
      // 図も回る（幅 60 cm = 120 px、奥行き 120 cm = 240 px）。家具は選ばれたまま。大きさの欄も新しい値
      await waitFor(() => expect(nodeOf(r.container, 'furniture-8')).toHaveStyle({ width: '120px', height: '240px' }))
      expect(nodeOf(r.container, 'furniture-8')).toHaveClass('selected')
      expect(within(screen.getByRole('region', { name: '選んだもの' })).getByRole('heading', { name: '家具 机' })).toBeInTheDocument()
      expect(screen.getByLabelText('幅（cm）')).toHaveValue('60')
      expect(screen.getByLabelText('奥行き（cm）')).toHaveValue('120')
      expect(button).toHaveFocus()
      // 取り直さない（位置の保存と同じ）
      expect(graphCalls(calls)).toBe(1)
    })

    test('上に何も無い家具には、実物の数の文を出さない', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(desk({ items: [] })) })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      expect(within(panel).getByRole('button', { name: '90 度回す' })).toBeInTheDocument()
      expect(within(panel).queryByText(/一緒に回ります/)).not.toBeInTheDocument()
    })

    // ほかの画面で、部屋の奥行きが 120 に縮められていた（取り直すと、回した机 (80, 20) 60 × 120 は奥行きに収まらない）
    const shallow = () => desk({ rooms: [roomOf({ id: 4, depth_cm: 120 })] })

    test('422 → 取り直した内容で回しても部屋に収まらない → 「回すと、部屋の外に出ます」をボタンのそばに出し、図は元のまま。位置を保存できなかった文は出さない', async () => {
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(graphCalls(calls) <= 1 ? desk() : shallow()),
        'PUT /api/rooms/4/layout': () => failure(422, 'VALIDATION', { furniture: '部屋の外に出ます' }),
      })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      expect(await within(panel).findByRole('alert')).toHaveTextContent('回すと、部屋の外に出ます')
      await waitFor(() => expect(nodeOf(r.container, 'furniture-8')).toHaveStyle({ width: '240px', height: '120px' }))
      await waitFor(() => expect(graphCalls(calls)).toBe(2))
      expect(layoutPuts(calls)).toHaveLength(1)
      expect(planNotice().queryByText('位置を保存できませんでした')).not.toBeInTheDocument()
      expect(r.path()).toBe('/places/1/plan/4')
    })

    test('422 でも、取り直した内容で回せば部屋に収まる（上の実物が、ほかの画面で外されていた）→ 「ほかの画面で変更されていました。読み込み直しました」', async () => {
      // ほかの画面で、ルーター（実物 3）が部屋から外されていた
      const unplaced = () => desk({ items: [itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 80, plan_y_cm: 70 }), itemOf({ id: 3, name: 'ルーター' })] })
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(graphCalls(calls) <= 1 ? desk() : unplaced()),
        'PUT /api/rooms/4/layout': () => failure(422, 'VALIDATION', { items: 'この部屋に置いていない実物があります。読み込み直してください' }),
      })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      expect(await within(panel).findByRole('alert')).toHaveTextContent('ほかの画面で変更されていました。読み込み直しました')
      expect(within(panel).queryByText('回すと、部屋の外に出ます')).not.toBeInTheDocument()
      // 取り直した内容（上の実物は PC だけ）が出ている
      expect(within(panel).getByText('上に載っている実物（1 個）も、一緒に回ります')).toBeInTheDocument()
      expect(layoutPuts(calls)).toHaveLength(1)
      expect(planNotice().queryByText('位置を保存できませんでした')).not.toBeInTheDocument()
    })

    test('422 の後の取り直しが失敗した（500）→ 「読み込み直しました」とは出さず、一般の誤りの文', async () => {
      // 最初の読み込みだけ成功し、その後の取り直しは、どれも 500
      let gets = 0
      const calls = stubApi({
        'GET /api/places/1/graph': () => (++gets === 1 ? json(desk()) : failure(500, 'INTERNAL')),
        'PUT /api/rooms/4/layout': () => failure(422, 'VALIDATION', { items: 'この部屋に置いていない実物があります。読み込み直してください' }),
      })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      expect(await within(panel).findByRole('alert')).toHaveTextContent('エラーが起きました')
      expect(screen.queryByText('ほかの画面で変更されていました。読み込み直しました')).not.toBeInTheDocument()
      expect(screen.queryByText('回すと、部屋の外に出ます')).not.toBeInTheDocument()
      expect(graphCalls(calls)).toBeGreaterThanOrEqual(2)
    })

    test('422 で、取り直すと家具が消えていた → 図の枠の知らせに「ほかの画面で変更されていました。読み込み直しました」。選択は消える', async () => {
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(graphCalls(calls) <= 1 ? desk() : desk({ furniture: [] })),
        'PUT /api/rooms/4/layout': () => failure(422, 'VALIDATION', { furniture: 'この部屋に無い家具があります。読み込み直してください' }),
      })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      expect(await planNotice().findByText('ほかの画面で変更されていました。読み込み直しました')).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
      expect(screen.queryByText('回すと、部屋の外に出ます')).not.toBeInTheDocument()
    })

    test('回せなかった文は、その家具の大きさを変えた後や、動かした後には消える', async () => {
      // サーバの内容（取り直すと、これを返す）。回すのは、いつも 422
      let server = desk()
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(server),
        'PUT /api/rooms/4/layout': (body) => {
          const b = body as { furniture: { width_cm?: number }[] }
          if (b.furniture[0]?.width_cm !== undefined) return failure(422, 'VALIDATION', { furniture: '部屋の外に出ます' })
          return json({ ok: true })
        },
        'PUT /api/furniture/8': () => {
          server = shallowWith({ width_cm: 100 })
          return json({ furniture: server.furniture[0] })
        },
      })
      const shallowWith = (f: Partial<Graph['furniture'][number]>) => ({ ...shallow(), furniture: [{ ...shallow().furniture[0], ...f }] })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      server = shallow()
      const rotate = within(panel).getByRole('button', { name: '90 度回す' })
      const outside = () => within(panel).queryByText('回すと、部屋の外に出ます')

      // 回せない → 文。大きさを変える（幅 100）→ 文は消える
      await r.user.click(rotate)
      expect(await within(panel).findByRole('alert')).toHaveTextContent('回すと、部屋の外に出ます')
      await waitFor(() => expect(graphCalls(calls)).toBe(2))
      const width = within(panel).getByLabelText('幅（cm）')
      await r.user.clear(width)
      await r.user.type(width, '100')
      await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
      await waitFor(() => expect(nodeOf(r.container, 'furniture-8')).toHaveStyle({ width: '200px' }))
      await waitFor(() => expect(outside()).not.toBeInTheDocument())

      // また回せない → 文。矢印キーで動かす → 文は消える
      await r.user.click(rotate)
      expect(await within(panel).findByText('回すと、部屋の外に出ます')).toBeInTheDocument()
      const node = nodeOf(r.container, 'furniture-8')!
      node.focus()
      fireEvent.keyDown(node, { key: 'ArrowRight' })
      await waitFor(() => expect(outside()).not.toBeInTheDocument(), { timeout: 2000 })
    })

    test('回すと部屋からはみ出す（画面で分かる）→ 送らずに、同じ文', async () => {
      // 部屋の奥行き 100 に、机 (0, 20) 120 × 60。回すと 60 × 120 で、奥行きに収まらない
      const calls = stubApi({ 'GET /api/places/1/graph': () => json(desk({ rooms: [roomOf({ id: 4, depth_cm: 100 })], furniture: [furnitureOf({ id: 8, room_id: 4, x_cm: 0, y_cm: 20 })], items: [] })) })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      expect(await within(panel).findByRole('alert')).toHaveTextContent('回すと、部屋の外に出ます')
      expect(calls.filter((c) => c.key.startsWith('PUT '))).toHaveLength(0)
    })

    test('矢印キーで動かした直後（保存を待つ 500 ms の間）に回す → 動かした分を先に送り、回すのは動かした後の位置から', async () => {
      const calls = stubApi({ 'GET /api/places/1/graph': () => json(desk()), 'PUT /api/rooms/4/layout': () => json({ ok: true }) })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      const node = nodeOf(r.container, 'furniture-8')!
      node.focus()
      for (let i = 0; i < 4; i++) fireEvent.keyDown(node, { key: 'ArrowRight' })
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      await waitFor(() => expect(layoutPuts(calls)).toHaveLength(2))
      const [moved, rotated] = layoutPuts(calls) as { furniture: { x_cm: number; y_cm: number }[]; items: unknown[] }[]
      const x = moved.furniture[0].x_cm
      expect(x).toBeGreaterThan(50)
      expect(moved).toEqual({ furniture: [{ id: 8, x_cm: x, y_cm: 50 }], items: [{ id: 1, x_cm: x + 30, y_cm: 70 }, { id: 3, x_cm: x + 100, y_cm: 100 }] })
      expect(rotated).toEqual({
        furniture: [{ id: 8, x_cm: x + 30, y_cm: 20, width_cm: 60, depth_cm: 120 }],
        items: [
          { id: 1, x_cm: x + 70, y_cm: 50, rotation: 90 },
          { id: 3, x_cm: x + 40, y_cm: 120, rotation: 0 },
        ],
      })
    })

    test('種類で絞っている間も回せる。絞り込みは外れない', async () => {
      const calls = stubApi({ 'GET /api/places/1/graph': () => json(desk()), 'PUT /api/rooms/4/layout': () => json({ ok: true }) })
      const r = renderAt('/places/1/plan/4?only=power')
      const panel = await pick(r.container, 'furniture-8')
      await r.user.click(within(panel).getByRole('button', { name: '90 度回す' }))
      await waitFor(() => expect(layoutPuts(calls)).toEqual([ROTATED]))
      expect(r.path()).toBe('/places/1/plan/4?only=power')
      expect(screen.getByRole('button', { name: /^種類で絞る/ })).toHaveAccessibleName('種類で絞る：電源（絞り込み中）')
    })

    test('送っている最中に、もう一度押しても、1 回しか送らない', async () => {
      let release: (r: Response) => void = () => {}
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(desk()),
        'PUT /api/rooms/4/layout': () => new Promise<Response>((resolve) => (release = resolve)),
      })
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      const button = within(panel).getByRole('button', { name: '90 度回す' })
      await r.user.click(button)
      await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
      await r.user.click(button)
      expect(layoutPuts(calls)).toHaveLength(1)
      release(json({ ok: true }))
      await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'))
      expect(layoutPuts(calls)).toHaveLength(1)
    })
  })
})
