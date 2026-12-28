import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { Graph, Item } from '../types'
import PlanPage from './PlanPage'
import { current as placeTarget } from '../../app/placeTarget'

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
// 広い幅の、パネルの上の段（見出し「一覧」の付いたまとまり。タブの並びは無い）
const shownTab = () => within(sidePanel()).getByRole('region', { name: '一覧' })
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
// 広い幅の「一覧」（上の段）が出ている
async function openList() {
  expect(await within(sidePanel()).findByRole('region', { name: '一覧' })).toBeVisible()
}
// 一覧の表の下の、「家具を足す」の節を開いて返す
async function openFurniture(r: { user: { click: (e: Element) => Promise<void> } }) {
  const section = within(shownTab()).getByRole('region', { name: '家具を足す' })
  const toggle = within(section).getByRole('button', { name: '家具を足す', expanded: false })
  await r.user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  return section
}
// 一覧の上の入力（足す）を開いて、候補を返す
async function openAddBox(r: { user: { click: (e: Element) => Promise<void> } }) {
  await r.user.click(within(shownTab()).getByRole('combobox', { name: '足す' }))
  return within(screen.getByRole('listbox', { name: '候補' }))
}
// 家具のフォームの「家具を足す」（送るボタン。節の開け閉めのボタンと同じ名前なので、aria-expanded の無い方）
// 家具を足す節の、送るボタン（節を開け閉めするボタン「家具を足す」とは、名前を分ける）
const submitOf = (form: HTMLElement) => within(form).getByRole('button', { name: '足す' })
const CATALOG_EMPTY = () => json({ definitions: [], page: 1, has_more: false })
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
    const form = await openFurniture(r)
    await r.user.type(within(form).getByLabelText('家具の名前'), '棚')
    await r.user.type(within(form).getByLabelText('幅（cm）'), '80')
    await r.user.type(within(form).getByLabelText('奥行き（cm）'), '40')
    await r.user.click(submitOf(form))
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

  test('上の段は「一覧」（タブの並びは無く、見出し。「管理」「足す」のタブは無い）。何も選んでいないとき、詳細は空（部屋の名前と大きさを出さない。案内は読み上げだけ）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    expect(within(sidePanel()).queryByRole('tablist')).not.toBeInTheDocument()
    expect(within(sidePanel()).getByRole('heading', { name: '一覧', level: 2 })).toBeInTheDocument()
    expect(shownTab()).toBeVisible()
    expect(within(detail()).getAllByRole('heading').map((h) => h.textContent)).toEqual(['詳細'])
    expect(within(detail()).queryByText(/400 × 300/)).not.toBeInTheDocument()
    expect(within(detail()).getByText('図の中の家具か実物を選んでください')).toHaveClass('visually-hidden')
    expect(detail().textContent).toBe('詳細図の中の家具か実物を選んでください') // 見出し「詳細」と、読み上げだけの案内
  })

  test('「一覧」：広い画面で行の名前を押すと、詳細に出て、焦点は行のボタンに残る（上の段は「一覧」のまま）。図でも選ばれる。もう一度押しても選んだまま', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openList()
    const list = shownTab()
    const pcRow = () => within(list).getByRole('button', { name: /^機器 PC/ })
    expect(within(list).getByRole('region', { name: '実物' })).toBeInTheDocument()
    await r.user.click(pcRow())
    expect(shownTab()).toBeVisible()
    await within(within(detail()).getByRole('region', { name: '選んだもの' })).findByRole('heading', { name: '機器 PC' })
    await waitFor(() => expect(nodeOf(r.container, 'item-1')).toHaveClass('selected'))
    expect(pcRow()).toHaveAttribute('aria-current', 'true')
    expect(pcRow()).toHaveFocus()
    await r.user.click(pcRow())
    expect(pcRow()).toHaveAttribute('aria-current', 'true')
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
    await r.user.click(within(screen.getByRole('tabpanel', { name: '一覧' })).getByRole('button', { name: /^機器 PC/ }))
    expect(barTab('詳細')).toHaveAttribute('aria-selected', 'true')
    const panel = within(screen.getByRole('tabpanel', { name: '詳細' })).getByRole('region', { name: '選んだもの' })
    expect(panel).toBeVisible()
    const heading = within(panel).getByRole('heading', { name: '機器 PC' })
    await waitFor(() => expect(heading).toHaveFocus())
  })

  test('狭い画面：一覧の「家具」の名前を押すと、「詳細」のタブに切り替わり、見出しへフォーカス', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const barTab = (name: string) => screen.getByRole('tab', { name })
    await r.user.click(barTab('一覧'))
    const furniture = within(screen.getByRole('tabpanel', { name: '一覧' })).getByRole('region', { name: '家具' })
    await r.user.click(within(furniture).getByRole('button', { name: '机' }))
    expect(barTab('詳細')).toHaveAttribute('aria-selected', 'true')
    const panel = within(screen.getByRole('tabpanel', { name: '詳細' })).getByRole('region', { name: '選んだもの' })
    const heading = within(panel).getByRole('heading', { name: '家具 机' })
    await waitFor(() => expect(heading).toHaveFocus())
  })

  test('「家具を足す」の節を開いたまま、図で家具を選ぶと、詳細に出る（上の段の一覧と、節は開いたまま）。詳細の中で Esc を押すと、詳細は空', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const form = await openFurniture(r)
    const panel = await pick(r.container, 'furniture-8')
    expect(detail()).toContainElement(panel)
    expect(within(form).getByRole('button', { name: '家具を足す', expanded: true })).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: '家具 机' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    within(panel).getByRole('button', { name: '90 度回す' }).focus()
    await r.user.keyboard('{Escape}')
    expect(shownTab()).toBeVisible()
    expect(within(detail()).getAllByRole('heading').map((h) => h.textContent)).toEqual(['詳細'])
    expect(screen.getByText('図の中の家具か実物を選んでください').closest('p')).toHaveFocus()
  })

  test('選んでいる箱を、たたんだ状態から押し直すと、開いて詳細に出る（上の段は一覧のまま）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await pick(r.container, 'item-1')
    await r.user.click(within(sidePanel()).getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    fireEvent.click(nodeOf(r.container, 'item-1')!)
    expect(within(detail()).getByRole('region', { name: '選んだもの' })).toBeVisible()
    expect(shownTab()).toBeVisible()
  })

  test('一覧の下の「家具を足す」：部屋の真ん中に足し、取り直す。足した家具が選ばれて詳細に出る（上の段は一覧のまま、節は開いたまま）。足す欄は空に戻る', async () => {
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
    const form = await openFurniture(r)
    await r.user.type(within(form).getByLabelText('家具の名前'), '棚')
    await r.user.type(within(form).getByLabelText('幅（cm）'), '80')
    await r.user.type(within(form).getByLabelText('奥行き（cm）'), '40')
    await r.user.click(submitOf(form))
    await waitFor(() => expect(nodeOf(r.container, 'furniture-9')).not.toBeNull())
    expect(calls.find((c) => c.key === 'POST /api/rooms/4/furniture')?.body).toEqual({ name: '棚', x_cm: 160, y_cm: 130, width_cm: 80, depth_cm: 40 })
    const heading = await within(detail()).findByRole('heading', { name: '家具 棚' })
    await waitFor(() => expect(heading).toHaveFocus())
    expect(shownTab()).toBeVisible()
    await waitFor(() => expect(nodeOf(r.container, 'furniture-9')).toHaveClass('selected'))
    expect(within(screen.getByRole('region', { name: '家具を足す' })).getByLabelText('家具の名前')).toHaveValue('')
    expect(within(screen.getByRole('region', { name: '家具を足す' })).getByRole('button', { name: '家具を足す', expanded: true })).toBeInTheDocument()
  })

  test('「一覧」の並び：入力（足す）、実物の表、家具の表、開け閉めする節「家具を足す」（最初は閉じている）。定義の節（定義から置く、探して取り込む）と「置けるもの」は無い', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()), 'GET /api/definitions': () => json({ definitions: [] }) })
    renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const box = within(shownTab()).getByRole('combobox', { name: '足す' })
    const names = within(shownTab())
      .getAllByRole('region')
      .map((el) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent)
    expect(names).toEqual(['実物', '家具', '家具を足す'])
    const table = within(shownTab()).getByRole('region', { name: '実物' })
    expect(box.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const furniture = within(shownTab()).getByRole('region', { name: '家具を足す' })
    expect(within(furniture).getByRole('button', { name: '家具を足す' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(furniture).queryByLabelText('家具の名前')).not.toBeInTheDocument()
    expect(within(shownTab()).queryByText('置けるもの')).not.toBeInTheDocument()
    expect(within(sidePanel()).queryByRole('region', { name: '定義から置く' })).not.toBeInTheDocument()
  })

  test('入力の候補から置く → placement つきで作り（いまの部屋の真ん中、向き 0、高さなし。結線図には載せない）、取り直す。図に箱が現れる（選ばない）。ケーブルの候補は選べず、理由の文', async () => {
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
      'GET /api/catalog?page=1': CATALOG_EMPTY,
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places/1/items': () => {
        created = true
        return json({ item: made, definition: monitorDefinition() }, 201)
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const options = await openAddBox(r)
    // ケーブルは選べない（理由の文）
    const cable = await options.findByRole('option', { name: /HDMI ケーブル/ })
    expect(cable).toHaveAttribute('aria-disabled', 'true')
    expect(cable).toHaveTextContent('ケーブルは、部屋には置けません')
    await r.user.click(options.getByRole('option', { name: /メーカー MON-27 モニター/ }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/places/1/items'))
    // 書斎は 400 × 300。真ん中は (200, 150)
    expect(calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toEqual({
      definition_id: 2,
      name: null,
      placement: { room_id: 4, x_cm: 200, y_cm: 150, rotation: 0, height_cm: null },
    })
    await waitFor(() => expect(nodeOf(r.container, 'item-7')).not.toBeNull())
    expect(shownTab()).toBeVisible()
    // 足した実物は選ばない（設計書 5.17）
    expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
  })

  test('入力の候補から置くのが 409 TOO_MANY → 「この場所の実物は 300 個までです」（家具の文ではない）', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(full()),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 2, maker: 'メーカー', model: 'MON-27', name: 'モニター' })] }),
      'GET /api/catalog?page=1': CATALOG_EMPTY,
      'POST /api/places/1/items': () => failure(409, 'TOO_MANY'),
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const options = await openAddBox(r)
    await r.user.click(await options.findByRole('option', { name: /メーカー MON-27 モニター/ }))
    expect(await within(shownTab()).findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
  })

  test('汎用を選んで置くのが 409 DEFINITIONS_FULL（写しを作れない）→ 定義の上限の文（実物の文ではない）', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(full()),
      'GET /api/definitions': () => json({ definitions: [] }),
      'GET /api/catalog?page=1': () =>
        json({ definitions: [summaryOf({ id: 100, kind: 'adapter', maker: '', model: '', name: '変換アダプタ', mine: false, generic: true })], page: 1, has_more: false }),
      'POST /api/places/1/items': () => failure(409, 'DEFINITIONS_FULL'),
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const options = await openAddBox(r)
    await r.user.click(await options.findByRole('option', { name: /変換アダプタ/ }))
    const alert = await within(shownTab()).findByRole('alert')
    expect(alert).toHaveTextContent('定義は 500 個までです。使っていない定義を消してから、試してください')
    expect(alert).not.toHaveTextContent('実物')
  })

  test('入力の候補から置くときに部屋が消されていた（422 room_id）→ 取り直して、入口へ移り、理由の文', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : full()),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 2, maker: 'メーカー', model: 'MON-27', name: 'モニター' })] }),
      'GET /api/catalog?page=1': CATALOG_EMPTY,
      'POST /api/places/1/items': () => {
        gone = true
        return failure(422, 'VALIDATION', { room_id: 'この場所の部屋を選んでください' })
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    const options = await openAddBox(r)
    await r.user.click(await options.findByRole('option', { name: /メーカー MON-27 モニター/ }))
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

  describe('一覧（場所の実物の全部。結線図と同じ部品）', () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => localStorage.clear())

    // 書斎（部屋 4、400 × 300）に机（家具 8）。PC（1）は (100, 80)、モニター（2）は (300, 200)。予備の PC（3）は居間（部屋 5）。
    // 古いモニター（6）は置いていない。ケーブル 4（150 cm）は PC とモニターの間（直線 233.2 cm で短い）。ケーブル 7 はつながっていない。
    // PC の LAN と予備の PC の LAN は直接
    function listServer(over: Partial<Graph> = {}) {
      let items: Item[] = [
        itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }),
        itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 300, plan_y_cm: 200 }),
        itemOf({ id: 3, name: '予備の PC', room_id: 5, plan_x_cm: 10, plan_y_cm: 10 }),
        itemOf({ id: 4, definition_id: 3 }),
        itemOf({ id: 6, definition_id: 2, name: '古いモニター' }),
        itemOf({ id: 7, definition_id: 3, name: '予備のケーブル' }),
      ]
      const graph = () =>
        graphOf({
          rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間' })],
          furniture: [furnitureOf({ id: 8, room_id: 4 })],
          definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
          items,
          connections: [
            connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
            connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
            connectionOf({ id: 3, a: { item_id: 1, port_id: 12 }, b: { item_id: 3, port_id: 12 } }),
          ],
          ...over,
        })
      // 置き場所の PUT は、サーバと同じく、送った値で実物を書き換えて返す
      const place = (id: number) => (body: unknown) => {
        const b = body as { room_id: number; x_cm: number; y_cm: number; rotation: 0; height_cm: null }
        items = items.map((i) => (i.id === id ? { ...i, room_id: b.room_id, plan_x_cm: b.x_cm, plan_y_cm: b.y_cm, rotation: b.rotation, height_cm: b.height_cm } : i))
        return json({ item: items.find((i) => i.id === id) })
      }
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(graph()),
        'PUT /api/items/3/placement': place(3),
        'PUT /api/items/6/placement': place(6),
      })
      return calls
    }
    const listTab = () => within(shownTab())
    const rowTexts = () =>
      within(within(shownTab()).getByRole('region', { name: '実物' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent!.trim())
    const rowOf = (title: string) => within(shownTab()).getByRole('button', { name: new RegExp(`^(機器|ケーブル) ${title}`) }).closest('li')!
    const selectedPanel = () => within(within(detail()).getByRole('region', { name: '選んだもの' }))
    const markedEdges = (container: HTMLElement) => [...container.querySelectorAll('.react-flow__edge.is-selected')].map((e) => e.getAttribute('data-id'))

    test('一覧は、場所の実物の全部（名前の順）。置いていない・ほかの部屋・線の無いケーブルは薄い行で、理由の文。家具と、直接の線は出ない。「ケーブル」「別の部屋へ」の見出しは無い', async () => {
      listServer()
      renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      expect(rowTexts()).toEqual([
        'HDMI ケーブル（150 cm） ⚠',
        'PC ⚠',
        'モニター ⚠',
        '古いモニター 置いていません',
        '予備の PC 居間にあります',
        '予備のケーブル（150 cm） この部屋に線がありません',
      ])
      // 薄い行の理由の文は、読み上げだけ（見える所には出さない）
      expect(within(rowOf('予備の PC')).getByText('居間にあります')).toHaveClass('visually-hidden')
      expect(rowOf('予備の PC')).toHaveClass('is-off')
      expect(rowOf('古いモニター')).toHaveClass('is-off')
      expect(rowOf('予備のケーブル')).toHaveClass('is-off')
      expect(rowOf('PC')).not.toHaveClass('is-off')
      expect(rowOf('HDMI ケーブル')).not.toHaveClass('is-off')
      expect(within(rowOf('PC')).getByRole('img', { name: 'ケーブルが短い' })).toBeInTheDocument()
      for (const name of ['置いてあるもの', 'ケーブル', '別の部屋へ']) expect(listTab().queryByRole('heading', { name })).not.toBeInTheDocument()
      // 家具は、実物の表には出ない（下の「家具」の表に出る）
      expect(within(listTab().getByRole('region', { name: '実物' })).queryByText(/机/, { selector: '.list-name' })).not.toBeInTheDocument()
      // 右のボタンは、置いていない実物だけ（名前に実物の名前）
      expect(listTab().getAllByRole('button', { name: /をこの部屋に置く$/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['古いモニターをこの部屋に置く'])
      expect(listTab().getByRole('button', { name: '古いモニターをこの部屋に置く' })).toHaveAttribute('title', 'この部屋に置く')
    })

    test('一覧で選ぶと、詳細の名前のすぐ下に、場所の文：置いてあれば位置、置いていなければ「置いていません」。ほかの部屋なら「（部屋）にあります」', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      const noteUnder = (heading: HTMLElement) => heading.nextElementSibling
      await r.user.click(listTab().getByRole('button', { name: /^機器 PC/ }))
      expect(noteUnder(await selectedPanel().findByRole('heading', { name: '機器 PC' }))).toHaveTextContent('左から 100 cm、奥から 80 cm、0 度、高さの指定なし、机の上')
      await r.user.click(listTab().getByRole('button', { name: /^機器 古いモニター/ }))
      expect(noteUnder(await selectedPanel().findByRole('heading', { name: '機器 古いモニター' }))).toHaveTextContent('置いていません')
      await r.user.click(listTab().getByRole('button', { name: /^機器 予備の PC/ }))
      expect(noteUnder(await selectedPanel().findByRole('heading', { name: '機器 予備の PC' }))).toHaveTextContent(/^居間にあります$/)
    })

    test('実物の表の下に「家具」の表（この部屋の家具。名前と大きさ）。その下に「家具を足す」。名前を押すと、詳細に家具のフォーム。図で選ぶと、行に印', async () => {
      listServer({ furniture: [furnitureOf({ id: 8, room_id: 4 }), furnitureOf({ id: 9, room_id: 4, name: '棚', width_cm: 80, depth_cm: 30 }), furnitureOf({ id: 10, room_id: 5, name: '居間の机' })] })
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      const items = listTab().getByRole('region', { name: '実物' })
      const furniture = listTab().getByRole('region', { name: '家具' })
      const add = listTab().getByRole('region', { name: '家具を足す' })
      expect(items.compareDocumentPosition(furniture) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(furniture.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(within(furniture).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['机 120 × 60 cm', '棚 80 × 30 cm'])
      await r.user.click(within(furniture).getByRole('button', { name: '机' }))
      const panel = await selectedPanel().findByRole('heading', { name: '家具 机' })
      expect(panel).toBeInTheDocument()
      expect(selectedPanel().getByRole('textbox', { name: '家具の名前' })).toHaveValue('机')
      expect(within(furniture).getByRole('button', { name: '机' })).toHaveAttribute('aria-current', 'true')
      // 図の箱も選ばれる
      await waitFor(() => expect(nodeOf(r.container, 'furniture-8')).toHaveClass('selected'))
      // 図で別の家具を選ぶと、表の行の印も移る
      await pick(r.container, 'furniture-9')
      await waitFor(() => expect(within(furniture).getByRole('button', { name: '棚' })).toHaveAttribute('aria-current', 'true'))
      expect(within(furniture).getByRole('button', { name: '机' })).not.toHaveAttribute('aria-current')
    })

    test('「家具を足す」の節の中で、同じ名前のボタンが 2 つ並ばない（送るボタンは「足す」）', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      const section = await openFurniture(r)
      expect(within(section).getAllByRole('button', { name: '家具を足す' })).toHaveLength(1)
      expect(within(section).getByRole('button', { name: '足す' })).toHaveAttribute('type', 'submit')
    })

    test('並べ替えは、結線図で選んだものと同じ（覚えた「種類」の順）。替えると覚える', async () => {
      localStorage.setItem('cx.list.sort', 'kind')
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      expect(rowTexts().map((t) => t.split(' ')[0])).toEqual(['PC', 'モニター', '古いモニター', '予備の', 'HDMI', '予備のケーブル（150'])
      await r.user.click(listTab().getByRole('radio', { name: '名前' }))
      expect(localStorage.getItem('cx.list.sort')).toBe('name')
      expect(rowTexts()[0]).toMatch(/^HDMI ケーブル/)
    })

    test('置いていない実物の行の「この部屋に置く」→ 部屋の真ん中に、向き 0、高さなしで置き、図に現れる。選んでいるものは変えない。焦点は行の名前へ', async () => {
      const calls = listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^機器 PC/ }))
      await selectedPanel().findByRole('heading', { name: '機器 PC' })
      await r.user.click(listTab().getByRole('button', { name: '古いモニターをこの部屋に置く' }))
      await waitFor(() => expect(nodeOf(r.container, 'item-6')).not.toBeNull())
      expect(calls.find((c) => c.key === 'PUT /api/items/6/placement')?.body).toEqual({ room_id: 4, x_cm: 200, y_cm: 150, rotation: 0, height_cm: null })
      expect(selectedPanel().getByRole('heading', { name: '機器 PC' })).toBeInTheDocument()
      expect(nodeOf(r.container, 'item-6')).not.toHaveClass('selected')
      await waitFor(() => expect(rowOf('古いモニター')).not.toHaveClass('is-off'))
      expect(listTab().queryByRole('button', { name: '古いモニターをこの部屋に置く' })).not.toBeInTheDocument()
      await waitFor(() => expect(within(rowOf('古いモニター')).getByRole('button', { name: /^機器 古いモニター/ })).toHaveFocus())
    })

    test('ほかの部屋の実物を選んだまま、部屋の床を押すと、選ぶのをやめる。一覧の行で Esc を押しても、やめる（焦点は行のまま）', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      const spare = () => listTab().getByRole('button', { name: /^機器 予備の PC/ })
      await r.user.click(spare())
      await selectedPanel().findByRole('heading', { name: '機器 予備の PC' })
      fireEvent.click(r.container.querySelector<HTMLElement>('.react-flow__node[data-id="room"]')!)
      await waitFor(() => expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
      expect(rowOf('予備の PC')).not.toHaveClass('is-current')
      await r.user.click(spare())
      await selectedPanel().findByRole('heading', { name: '機器 予備の PC' })
      await r.user.keyboard('{Escape}')
      expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
      expect(spare()).toHaveFocus()
    })

    test('ケーブルの長さの欄で Esc を押しても、選ぶのをやめない', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^ケーブル HDMI ケーブル/ }))
      await selectedPanel().findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })
      const length = selectedPanel().getByLabelText(/長さ/)
      await r.user.clear(length)
      await r.user.type(length, '300')
      await r.user.keyboard('{Escape}')
      expect(selectedPanel().getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
      expect(length).toHaveValue('300')
    })

    test('ほかの部屋の実物の行には、ボタンが無い。選ぶと、詳細に居場所と「この部屋へ移す」。押すと移り、選ばれたまま（図の箱も選ばれる）', async () => {
      const calls = listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      expect(within(rowOf('予備の PC')).getAllByRole('button')).toHaveLength(1)
      await r.user.click(listTab().getByRole('button', { name: /^機器 予備の PC/ }))
      await selectedPanel().findByRole('heading', { name: '機器 予備の PC' })
      // 図の上では、何も選ばない（この部屋に箱が無い）
      expect(r.container.querySelector('.react-flow__node.selected')).toBeNull()
      expect(selectedPanel().getByLabelText('名前')).toHaveValue('予備の PC')
      expect(selectedPanel().getByRole('link', { name: '定義を見る' })).toBeInTheDocument()
      expect(selectedPanel().getByRole('region', { name: 'つながり' })).toHaveTextContent('LAN → PC — LAN')
      const move = selectedPanel().getByRole('button', { name: 'この部屋へ移す' })
      expect(move).toHaveAccessibleDescription('いまは居間にあります。移すと、この部屋の真ん中に置きます')
      expect(selectedPanel().queryByRole('button', { name: 'この部屋に置く' })).not.toBeInTheDocument()
      await r.user.click(move)
      await waitFor(() => expect(nodeOf(r.container, 'item-3')).toHaveClass('selected'))
      expect(calls.find((c) => c.key === 'PUT /api/items/3/placement')?.body).toEqual({ room_id: 4, x_cm: 200, y_cm: 150, rotation: 0, height_cm: null })
      const heading = selectedPanel().getByRole('heading', { name: '機器 予備の PC' })
      expect(selectedPanel().getByRole('button', { name: '部屋から外す' })).toBeInTheDocument()
      await waitFor(() => expect(heading).toHaveFocus())
    })

    test('どの部屋にも無い実物の詳細には「この部屋に置く」。押すと置いて、選ばれたまま', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^機器 古いモニター/ }))
      await selectedPanel().findByRole('heading', { name: '機器 古いモニター' })
      expect(selectedPanel().queryByRole('button', { name: 'この部屋へ移す' })).not.toBeInTheDocument()
      await r.user.click(selectedPanel().getByRole('button', { name: 'この部屋に置く' }))
      await waitFor(() => expect(nodeOf(r.container, 'item-6')).toHaveClass('selected'))
      expect(selectedPanel().getByRole('heading', { name: '機器 古いモニター' })).toBeInTheDocument()
    })

    test('部屋に無い実物の名前を書きかけたまま、一覧のその行の「この部屋に置く」→ 書きかけは残り、図の箱も選ばれる', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^機器 古いモニター/ }))
      await selectedPanel().findByRole('heading', { name: '機器 古いモニター' })
      await r.user.clear(selectedPanel().getByLabelText('名前'))
      await r.user.type(selectedPanel().getByLabelText('名前'), '書きかけ')
      await r.user.click(listTab().getByRole('button', { name: '古いモニターをこの部屋に置く' }))
      await waitFor(() => expect(nodeOf(r.container, 'item-6')).toHaveClass('selected'))
      expect(selectedPanel().getByRole('button', { name: '部屋から外す' })).toBeInTheDocument()
      expect(selectedPanel().getByLabelText('名前')).toHaveValue('書きかけ')
    })

    test.each([['この部屋に置く', '古いモニター', 6], ['この部屋へ移す', '予備の PC', 3]] as const)(
      '部屋に無い実物の名前を書きかけたまま、詳細の「%s」→ 書きかけは残る',
      async (button, title, id) => {
        listServer()
        const r = renderAt('/places/1/plan/4')
        await screen.findByRole('region', { name: '配置図' })
        await openList()
        await r.user.click(listTab().getByRole('button', { name: new RegExp(`^機器 ${title}`) }))
        await selectedPanel().findByRole('heading', { name: `機器 ${title}` })
        await r.user.clear(selectedPanel().getByLabelText('名前'))
        await r.user.type(selectedPanel().getByLabelText('名前'), '書きかけ')
        await r.user.click(selectedPanel().getByRole('button', { name: button }))
        await waitFor(() => expect(nodeOf(r.container, `item-${id}`)).toHaveClass('selected'))
        expect(selectedPanel().getByRole('button', { name: '部屋から外す' })).toBeInTheDocument()
        expect(selectedPanel().getByLabelText('名前')).toHaveValue('書きかけ')
      },
    )

    test('ケーブルの行を選ぶと、詳細に、名前、長さの欄、両端、距離、短いときの警告、「定義を見る」「結線図で開く」。図の線に印。「実物を消す」と結線の操作は無い', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^ケーブル HDMI ケーブル/ }))
      await selectedPanel().findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })
      expect(selectedPanel().getByLabelText(/長さ/)).toBeInTheDocument()
      expect(selectedPanel().queryByLabelText('名前')).not.toBeInTheDocument()
      expect(selectedPanel().getByText('PC — モニター')).toBeInTheDocument()
      expect(selectedPanel().getByText('直線 233.2 cm')).toBeInTheDocument()
      expect(selectedPanel().getByText('足りないかもしれません').closest('.line-warning')).not.toBeNull()
      expect(selectedPanel().getByRole('link', { name: '定義を見る' })).toBeInTheDocument()
      expect(selectedPanel().getByRole('link', { name: '結線図で開く' })).toHaveAttribute('href', '/places/1')
      for (const name of ['実物を消す', 'ケーブルごと消す', '外す（ケーブルは残す）', 'ケーブルを替える']) {
        expect(selectedPanel().queryByRole('button', { name })).not.toBeInTheDocument()
      }
      await waitFor(() => expect(markedEdges(r.container)).toEqual(['k4']))
      expect(rowOf('HDMI ケーブル')).toHaveClass('is-current')
      // 図の空いた所を押して選ぶのをやめると、印も消え、詳細は空（ケーブルの箱は図に無いので、図には何も選ばれていない）
      fireEvent.click(r.container.querySelector<HTMLElement>('.react-flow__pane')!)
      await waitFor(() => expect(markedEdges(r.container)).toEqual([]))
      expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
      expect(rowOf('HDMI ケーブル')).not.toHaveClass('is-current')
    })

    test('この部屋に線が無いケーブルを選ぶと、詳細だけ（図に印は無い）', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^ケーブル 予備のケーブル/ }))
      await selectedPanel().findByRole('heading', { name: 'ケーブル 予備のケーブル（150 cm）' })
      expect(selectedPanel().getByText('つながっていません')).toBeInTheDocument()
      expect(selectedPanel().getByText('この部屋に線がありません')).toBeInTheDocument()
      expect(markedEdges(r.container)).toEqual([])
    })

    test('実物の詳細の「つながり」：ケーブルがはさまっている行はボタン。押すと、そのケーブルが選ばれ、見出しへ焦点。直接の行はボタンにならない', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      const panel = within(await pick(r.container, 'item-1'))
      const links = within(panel.getByRole('region', { name: 'つながり' }))
      expect(links.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['HDMI 出力のつながりを選ぶ: モニター'])
      await r.user.click(links.getByRole('button', { name: 'HDMI 出力のつながりを選ぶ: モニター' }))
      const heading = await selectedPanel().findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })
      await waitFor(() => expect(heading).toHaveFocus())
      await waitFor(() => expect(markedEdges(r.container)).toEqual(['k4']))
      expect(nodeOf(r.container, 'item-1')).not.toHaveClass('selected')
    })

    test('家具は、図の上で押して選ぶ（いままでどおり）', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4')
      const panel = await pick(r.container, 'furniture-8')
      expect(within(panel).getByRole('heading', { name: '家具 机' })).toBeInTheDocument()
    })

    test('種類で絞っていても、一覧は減らず、上に「絞っています」も出ない。絞って線が見えないケーブルを選ぶと、詳細だけ（印は無い）', async () => {
      listServer()
      const r = renderAt('/places/1/plan/4?only=network')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      expect(rowTexts()).toHaveLength(6)
      expect(rowOf('HDMI ケーブル')).not.toHaveClass('is-off')
      expect(listTab().queryByText(/だけを表示しています/)).not.toBeInTheDocument()
      await r.user.click(listTab().getByRole('button', { name: /^ケーブル HDMI ケーブル/ }))
      await selectedPanel().findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })
      expect(selectedPanel().getByText('直線 233.2 cm')).toBeInTheDocument()
      expect(r.container.querySelectorAll('.react-flow__edge')).toHaveLength(0)
      expect(markedEdges(r.container)).toEqual([])
    })

    test('部屋に何も置いていなくても、場所に実物があれば、一覧は出る（薄い行）', async () => {
      stubApi({
        'GET /api/places/1/graph': () =>
          json(graphOf({ rooms: [roomOf({ id: 4 })], items: [itemOf({ id: 1, name: 'PC' }), itemOf({ id: 2, definition_id: 2, name: 'モニター' })] })),
      })
      renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      expect(rowTexts()).toEqual(['PC 置いていません', 'モニター 置いていません'])
    })

    test('実物が 1 つも無いときは「実物は、まだありません」と「実物を足す」（押すと、一覧の上の入力へ焦点）', async () => {
      stubApi({
        'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })], items: [] })),
        'GET /api/definitions': () => json({ definitions: [] }),
        'GET /api/catalog?page=1': CATALOG_EMPTY,
      })
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      expect(listTab().getByText('実物は、まだありません')).toBeInTheDocument()
      await r.user.click(listTab().getByRole('button', { name: '実物を足す' }))
      expect(listTab().getByRole('combobox', { name: '足す' })).toHaveFocus()
    })

    test('選んでいた、ほかの部屋の実物が、取り直しで消えると（ほかの画面で消された）、詳細は空に戻る。落ちない', async () => {
      let gone = false
      const items = () => [
        itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }),
        itemOf({ id: 6, name: '古いモニター', ...(gone ? { room_id: 4, plan_x_cm: 200, plan_y_cm: 150 } : {}) }),
        ...(gone ? [] : [itemOf({ id: 3, name: '予備の PC', room_id: 5, plan_x_cm: 10, plan_y_cm: 10 })]),
      ]
      stubApi({
        'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間' })], items: items() })),
        'PUT /api/items/6/placement': () => {
          gone = true
          return json({ item: items()[1] })
        },
      })
      const r = renderAt('/places/1/plan/4')
      await screen.findByRole('region', { name: '配置図' })
      await openList()
      await r.user.click(listTab().getByRole('button', { name: /^機器 予備の PC/ }))
      await selectedPanel().findByRole('heading', { name: '機器 予備の PC' })
      // 行から置く（選んでいるものは変えない）。その取り直しで、予備の PC は無くなっている
      await r.user.click(listTab().getByRole('button', { name: '古いモニターをこの部屋に置く' }))
      await waitFor(() => expect(nodeOf(r.container, 'item-6')).not.toBeNull())
      await waitFor(() => expect(within(detail()).getAllByRole('heading').map((h) => h.textContent)).toEqual(['詳細']))
      expect(listTab().queryByRole('button', { name: /^機器 予備の PC/ })).not.toBeInTheDocument()
    })
  })

  test('開いている間、「保存して置く」の置く先（placeTarget）を届け出る。部屋の真ん中に置く（選ばない）。ケーブルは、送らずに理由を返す', async () => {
    const made = itemOf({ id: 7, definition_id: 2, room_id: 4, plan_x_cm: 200, plan_y_cm: 150 })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(full()),
      'GET /api/definitions': () => json({ definitions: [] }),
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places/1/items': () => json({ item: made, definition: monitorDefinition() }, 201),
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await waitFor(() => expect(placeTarget()).not.toBeNull())
    expect(await placeTarget()!(summaryOf({ id: 3, kind: 'cable' }))).toEqual({ ok: false, fields: {}, top: 'ケーブルは、部屋には置けません', closed: false })
    expect(calls.some((c) => c.key === 'POST /api/places/1/items')).toBe(false)
    expect(await placeTarget()!(summaryOf({ id: 2 }))).toEqual({ ok: true })
    expect(calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toEqual({
      definition_id: 2,
      name: null,
      placement: { room_id: 4, x_cm: 200, y_cm: 150, rotation: 0, height_cm: null },
    })
    r.unmount()
    expect(placeTarget()).toBeNull()
  })
})
