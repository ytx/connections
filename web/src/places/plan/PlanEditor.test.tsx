import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { beforeAll, describe, expect, test } from 'vitest'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { furnitureOf, graphOf, itemOf, roomOf } from '../../test/places'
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
    expect(within(panel).getByRole('heading', { name: '家具: 机' })).toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '家具を消す' }))
    await r.user.click(within(panel).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
    await waitFor(() => expect(r.container.querySelector('.react-flow__node[data-id="furniture-8"]')).toBeNull())
    expect(graphCalls(calls)).toBe(2)
    // 欄の中にあったフォーカスは、何も選んでいないときの文へ移る（行き場を失わない）
    await waitFor(() => expect(screen.getByText('図の中の家具か実物を選んでください')).toHaveFocus())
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

  test('実物を回すときに部屋が消されていた（422 room_id）→ 理由の文を出して、入口へ。部屋が残っていなければ、作るフォームと文', async () => {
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
    expect(await screen.findByText('部屋がありません')).toBeInTheDocument()
    expect(await within(shownTab()).findByRole('button', { name: '部屋を作る' })).toBeVisible()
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

  test('タブは「選択」「一覧」「足す」「管理」。何も選んでいないときの「選択」は、部屋の名前と大きさと、選び方の案内', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    expect(within(sidePanel()).getAllByRole('tab').map((t) => t.textContent)).toEqual(['選択', '一覧', '足す', '管理'])
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(within(shownTab()).getByRole('heading', { name: '書斎　400 × 300 cm' })).toBeInTheDocument()
    expect(within(shownTab()).getByText('図の中の家具か実物を選んでください')).toBeInTheDocument()
  })

  test('「一覧」：置いてあるもの、ケーブル、別の部屋へ。行の「選ぶ」で、「選択」に切り替わり、見出しへフォーカス。図でも選ばれる', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '一覧')
    const list = shownTab()
    expect(within(list).getByRole('heading', { name: '置いてあるもの' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: 'ケーブル' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: '別の部屋へ' })).toBeInTheDocument()
    await r.user.click(within(list).getByRole('button', { name: '選ぶ' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    const heading = await within(screen.getByRole('region', { name: '選んだもの' })).findByRole('heading', { name: '機器: PC' })
    await waitFor(() => expect(heading).toHaveFocus())
    await waitFor(() => expect(nodeOf(r.container, 'item-1')).toHaveClass('selected'))
  })

  test('「一覧」のタブを開いたまま、図で家具を選ぶと、「選択」に切り替わる。選ぶのをやめても、タブは変えない', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '一覧')
    const panel = await pick(r.container, 'furniture-8')
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(within(panel).getByRole('heading', { name: '家具: 机' })).toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '選ぶのをやめる' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('図の中の家具か実物を選んでください')).toHaveFocus()
  })

  test('選んでいる箱を、「一覧」のタブから押し直すと、「選択」に切り替わる', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(full()) })
    const r = renderAt('/places/1/plan/4')
    await pick(r.container, 'item-1')
    await openTab(r, '一覧')
    fireEvent.click(nodeOf(r.container, 'item-1')!)
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
  })

  test('「足す」：家具を足す → 部屋の真ん中に足し、取り直す。足した家具が選ばれて「選択」に切り替わる。足す欄は空に戻る', async () => {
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
    await waitFor(() => expect(tab('選択')).toHaveAttribute('aria-selected', 'true'))
    const heading = await within(screen.getByRole('region', { name: '選んだもの' })).findByRole('heading', { name: '家具: 棚' })
    await waitFor(() => expect(heading).toHaveFocus())
    await waitFor(() => expect(nodeOf(r.container, 'furniture-9')).toHaveClass('selected'))
    await openTab(r, '足す')
    expect(within(screen.getByRole('region', { name: '家具を足す' })).getByLabelText('家具の名前')).toHaveValue('')
  })

  test('「足す」：「置く」→ 置いて取り直す。図に箱が現れ、置けるものから消える。置いた実物が選ばれて「選択」に切り替わる', async () => {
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
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    await waitFor(() => expect(nodeOf(r.container, 'item-2')).not.toBeNull())
    await waitFor(() => expect(tab('選択')).toHaveAttribute('aria-selected', 'true'))
    expect(await within(screen.getByRole('region', { name: '選んだもの' })).findByRole('heading', { name: '機器: モニター' })).toBeInTheDocument()
    await openTab(r, '足す')
    expect(await screen.findByText('置けるものは、ありません')).toBeInTheDocument()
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

  test('部屋の名前を変えるときに部屋が消されていた（404）→ 入口へ移り、理由の文', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : full()),
      'PUT /api/rooms/4': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '名前と大きさを変える' }))
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(await waitFor(() => planNotice().getByRole('alert'))).toHaveTextContent(ROOM_GONE)
  })

  test('部屋を消すときに部屋が消されていた（404）→ 入口へ移り、理由の文', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(gone ? { ...full(), rooms: [full().rooms[1]], furniture: [], items: [itemOf({ id: 1, name: 'PC' }), full().items[1]] } : full()),
      'DELETE /api/rooms/4': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '部屋を消す' }))
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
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
      'PUT /api/rooms/4': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
      'PUT /api/rooms/5/layout': () => failure(500, 'SERVER_ERROR'),
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '名前と大きさを変える' }))
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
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
})
