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
    // パネルの中にあったフォーカスは、図の枠へ移る（行き場を失わない）
    expect(document.activeElement).not.toBe(document.body)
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
    await r.user.click(await screen.findByRole('button', { name: '家具を足す' }))
    await r.user.type(screen.getByLabelText('家具の名前'), '棚')
    await r.user.type(screen.getByLabelText('幅（cm）'), '80')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '40')
    await r.user.click(within(screen.getByRole('region', { name: '家具を足す' })).getByRole('button', { name: '家具を足す' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(await screen.findByRole('heading', { name: '居間　400 × 300 cm' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(ROOM_GONE)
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
    expect(await screen.findByRole('button', { name: '部屋を作る' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(ROOM_GONE)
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
    const rooms = screen.getByRole('navigation', { name: '部屋' })
    await r.user.click(within(rooms).getByRole('link', { name: '寝室' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/6'))
    expect(screen.queryByText(ROOM_GONE)).not.toBeInTheDocument()
    await r.user.click(within(screen.getByRole('navigation', { name: '部屋' })).getByRole('link', { name: '居間' }))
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

  test('家具を足す → 部屋の真ん中に足し、取り直す。フォームは閉じて、フォーカスは「家具を足す」へ戻る', async () => {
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
    await r.user.click(await screen.findByRole('button', { name: '家具を足す' }))
    expect(screen.getByLabelText('家具の名前')).toHaveFocus()
    await r.user.type(screen.getByLabelText('家具の名前'), '棚')
    await r.user.type(screen.getByLabelText('幅（cm）'), '80')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '40')
    await r.user.click(within(screen.getByRole('region', { name: '家具を足す' })).getByRole('button', { name: '家具を足す' }))
    await waitFor(() => expect(r.container.querySelector('.react-flow__node[data-id="furniture-9"]')).not.toBeNull())
    expect(calls.find((c) => c.key === 'POST /api/rooms/4/furniture')?.body).toEqual({ name: '棚', x_cm: 160, y_cm: 130, width_cm: 80, depth_cm: 40 })
    expect(screen.queryByRole('region', { name: '家具を足す' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '家具を足す' })).toHaveFocus()
  })

  test('「置く」→ 置いて取り直す。図に箱が現れ、一覧から消える', async () => {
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
    await r.user.click(await screen.findByRole('button', { name: '置く' }))
    await waitFor(() => expect(r.container.querySelector('.react-flow__node[data-id="item-2"]')).not.toBeNull())
    expect(await screen.findByText('置けるものは、ありません')).toBeInTheDocument()
  })
})
