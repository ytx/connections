import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import type { Graph } from '../types'
import Plan, { type PlanSelection } from './Plan'
import { toPlan } from './planModel'
import type { PlanMove } from './usePlanSave'

beforeAll(() => {
  // jsdom には ResizeObserver が無い（React Flow が箱の大きさを測るのに使う）
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

// 書斎 400 × 300。机 (50, 50) 120 × 60、棚 (300, 200) 80 × 40。
// PC（60 × 30）は机の上 (80, 70)、モニターは机の上 (140, 70)、ルーターは床 (250, 250)、NAS は棚の上 (340, 220)。
// PC とモニターは 2 m のケーブル（足りる）、PC と NAS は 150 cm のケーブル（足りない）
function graph(): Graph {
  return graphOf({
    rooms: [roomOf({ id: 1 })],
    furniture: [furnitureOf({ id: 1 }), furnitureOf({ id: 2, name: '棚', x_cm: 300, y_cm: 200, width_cm: 80, depth_cm: 40 })],
    definitions: [graphDefinitionOf({ width_cm: 60, depth_cm: 30 }), monitorDefinition(), cableDefinition()],
    items: [
      itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 80, plan_y_cm: 70 }),
      itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 1, plan_x_cm: 140, plan_y_cm: 70 }),
      itemOf({ id: 3, name: 'ルーター', room_id: 1, plan_x_cm: 250, plan_y_cm: 250 }),
      itemOf({ id: 4, definition_id: 2, name: 'NAS', room_id: 1, plan_x_cm: 340, plan_y_cm: 220 }),
      itemOf({ id: 5, definition_id: 3, cable_length_cm: 200 }),
      itemOf({ id: 6, definition_id: 3 }),
    ],
    connections: [
      connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 5, port_id: 31 } }),
      connectionOf({ id: 2, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
      connectionOf({ id: 3, a: { item_id: 1, port_id: 12 }, b: { item_id: 6, port_id: 31 } }),
      connectionOf({ id: 4, a: { item_id: 6, port_id: 32 }, b: { item_id: 4, port_id: 22 } }),
    ],
  })
}

function renderPlan(sent = true) {
  const onMove = vi.fn((_moves: PlanMove[]) => sent)
  const onSelectionChange = vi.fn()
  const ui = (g: Graph) => (
    <div style={{ width: 800, height: 600 }}>
      <Plan plan={toPlan(g, 1)} onMove={onMove} onSelectionChange={onSelectionChange} />
    </div>
  )
  const r = render(ui(graph()))
  return { ...r, onMove, onSelectionChange, rerenderWith: (g: Graph) => r.rerender(ui(g)) }
}

const nodesOf = (container: HTMLElement, type: string) => [...container.querySelectorAll<HTMLElement>(`.react-flow__node-${type}`)]
const nodeOf = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!

describe('Plan', () => {
  test('種類で絞っているとき：仲間の線だけを描く。仲間の端子を持たない実物と、家具に data-dim（消さない。選べる）', () => {
    // USB：PC の LAN → NAS の USB-C の線だけ（両端で仲間が違う線）。PC は USB を持たないが、見えている線の端なので薄くしない。
    // モニターと NAS は USB-C を持つ。ルーター（PC と同じ定義）は USB を持たず、線も無い
    const { container } = render(
      <div style={{ width: 800, height: 600 }}>
        <Plan plan={toPlan(graph(), 1, 'usb')} onMove={vi.fn()} />
      </div>,
    )
    expect([...container.querySelectorAll('.react-flow__edge')].map((e) => e.getAttribute('data-id'))).toEqual(['k6'])
    const dimOf = (id: string) => nodeOf(container, id).querySelector('[data-dim]') !== null
    expect(['item-1', 'item-2', 'item-3', 'item-4'].map(dimOf)).toEqual([false, false, true, false])
    expect(['furniture-1', 'furniture-2'].map(dimOf)).toEqual([true, true])
    expect(nodesOf(container, 'planItem')).toHaveLength(4)
    expect(nodesOf(container, 'furniture')).toHaveLength(2)
  })

  test('絞っていなければ、どれにも data-dim を付けない', () => {
    const { container } = renderPlan()
    expect(container.querySelectorAll('[data-dim]')).toHaveLength(0)
  })

  test('部屋の枠が 1 つ、家具が 2 つ、実物が 4 つ。名前が出る', () => {
    const { container } = renderPlan()
    expect(screen.getByRole('region', { name: '配置図' })).toBeInTheDocument()
    expect(nodesOf(container, 'room')).toHaveLength(1)
    expect(nodesOf(container, 'furniture').map((n) => n.textContent)).toEqual(['机', '棚'])
    expect(nodesOf(container, 'planItem').map((n) => n.textContent)).toEqual(['PC', 'モニター', 'ルーター', 'NAS'])
    expect(nodesOf(container, 'planItem').map((n) => n.getAttribute('aria-label'))).toEqual(['実物: PC', '実物: モニター', '実物: ルーター', '実物: NAS'])
    // 名前の入る家具では、名前は家具の中（左上の角。CSS）
    expect(container.querySelectorAll('.plan-furniture-name-outside')).toHaveLength(0)
    // 部屋の枠は、選べず、Tab で止まらない
    expect(nodesOf(container, 'room')[0]).not.toHaveAttribute('tabindex', '0')
    // 「React Flow」の表示は残す
    expect(container.querySelector('.react-flow__attribution')).not.toBeNull()
  })

  test('狭い家具（名前が入らない）では、名前を家具の外に出す。重なった家具は、小さいほうを後に描く', () => {
    const g = graph()
    g.furniture = [
      ...g.furniture,
      furnitureOf({ id: 3, name: 'ラグ', x_cm: 0, y_cm: 150, width_cm: 300, depth_cm: 150 }),
      furnitureOf({ id: 4, name: 'サイドテーブル', x_cm: 60, y_cm: 55, width_cm: 30, depth_cm: 30 }),
    ]
    const { container } = render(
      <div style={{ width: 800, height: 600 }}>
        <Plan plan={toPlan(g, 1)} onMove={() => true} />
      </div>,
    )
    const side = nodeOf(container, 'furniture-4')
    expect(side.querySelector('.plan-furniture-name')).toHaveClass('plan-furniture-name-outside')
    // 面積の大きい順（後ほど上に見える）。ラグ（id 3）が先頭
    expect(nodesOf(container, 'furniture').map((n) => n.textContent)).toEqual(['ラグ', '机', '棚', 'サイドテーブル'])
  })

  test('箱の大きさは cm の 2 倍の px。PC は 120 × 60、モニター（大きさの無い定義）は 40 × 40 の丸', () => {
    const { container } = renderPlan()
    const pc = nodeOf(container, 'item-1')
    expect([pc.style.width, pc.style.height]).toEqual(['120px', '60px'])
    const monitor = nodeOf(container, 'item-2')
    expect([monitor.style.width, monitor.style.height]).toEqual(['40px', '40px'])
    expect(monitor.querySelector('.plan-item-mark')).not.toBeNull()
  })

  test('線のラベルは「ケーブルの名前（長さ）／直線 距離」。足りないかもしれない線に、文が出る', () => {
    const { container } = renderPlan()
    // PC (80, 70) とモニター (140, 70) は 60 cm、PC と NAS (340, 220) は √(260² + 150²) = 300.2 cm
    expect(screen.getByText('HDMI ケーブル（2 m）／直線 60 cm')).toBeInTheDocument()
    expect(screen.getByText('HDMI ケーブル（150 cm）／直線 300.2 cm')).toBeInTheDocument()
    const warnings = screen.getAllByText('足りないかもしれません')
    expect(warnings).toHaveLength(1)
    expect(warnings[0].closest('.plan-label')).toHaveTextContent('HDMI ケーブル（150 cm）／直線 300.2 cm⚠ 足りないかもしれません')
    expect(container.querySelectorAll('.plan-edge-short')).toHaveLength(1)
  })

  test('線は、Tab で止まらない（箱だけに止まる）', async () => {
    const { container } = renderPlan()
    const user = userEvent.setup()
    const edges = [...container.querySelectorAll('.react-flow__edge')]
    expect(edges).toHaveLength(2)
    for (const e of edges) expect(e).not.toHaveAttribute('tabindex', '0')
    const visited: Element[] = []
    for (let i = 0; i < 12; i++) {
      await user.tab()
      if (document.activeElement) visited.push(document.activeElement)
    }
    expect(visited.some((el) => el.closest('.react-flow__edge'))).toBe(false)
    expect(visited.some((el) => el.getAttribute('aria-label') === '家具: 机')).toBe(true)
  })

  test('家具を矢印キーで動かす → 乗っている実物も一緒に動いて見える。床の実物と、ほかの家具の実物は動かない。まとめて onMove（家具だけ、cm）', async () => {
    const { container, onMove, onSelectionChange } = renderPlan()
    const desk = nodeOf(container, 'furniture-1')
    const before = (id: string) => nodeOf(container, id).style.transform
    const pc0 = before('item-1')
    const monitor0 = before('item-2')
    const router0 = before('item-3')
    const nas0 = before('item-4')
    desk.focus()
    fireEvent.keyDown(desk, { key: 'Enter' })
    expect(onSelectionChange).toHaveBeenLastCalledWith({ type: 'furniture', id: 1 })
    // 選んだ家具は、乗っている実物より上に上がらない
    await waitFor(() => expect(desk).toHaveClass('selected'))
    expect(Number(desk.style.zIndex)).toBeLessThan(Number(nodeOf(container, 'item-1').style.zIndex))
    fireEvent.keyDown(desk, { key: 'ArrowRight' })
    fireEvent.keyDown(desk, { key: 'ArrowRight' })
    await waitFor(() => expect(before('item-1')).not.toBe(pc0))
    expect(before('item-2')).not.toBe(monitor0)
    expect(before('item-3')).toBe(router0)
    expect(before('item-4')).toBe(nas0)
    expect(onMove).not.toHaveBeenCalled()
    await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1), { timeout: 2000 })
    const [moves] = onMove.mock.calls[0]
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ type: 'furniture', id: 1, y_cm: 50 })
    expect(moves[0].x_cm).toBeGreaterThan(50)
    expect(Number.isInteger(moves[0].x_cm)).toBe(true)
  })

  test('onMove が「送らなかった」（false）を返したら、動かした家具と、一緒に動いた実物を、元の位置に戻す', async () => {
    const { container, onMove } = renderPlan(false)
    const desk = nodeOf(container, 'furniture-1')
    const desk0 = desk.style.transform
    const pc0 = nodeOf(container, 'item-1').style.transform
    desk.focus()
    fireEvent.keyDown(desk, { key: 'Enter' })
    fireEvent.keyDown(desk, { key: 'ArrowRight' })
    await waitFor(() => expect(nodeOf(container, 'item-1').style.transform).not.toBe(pc0))
    await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1), { timeout: 2000 })
    await waitFor(() => expect(nodeOf(container, 'furniture-1').style.transform).toBe(desk0))
    expect(nodeOf(container, 'item-1').style.transform).toBe(pc0)
  })

  test('動き終えた後に「乗っている」が変わったら、次の動きは、その時の位置で決める（前の動きの実物を引きずらない）', async () => {
    const { container, onMove, rerenderWith } = renderPlan()
    const desk = nodeOf(container, 'furniture-1')
    desk.focus()
    fireEvent.keyDown(desk, { key: 'Enter' })
    fireEvent.keyDown(desk, { key: 'ArrowRight' })
    await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1), { timeout: 2000 })
    const [[moved]] = onMove.mock.calls[0]
    const dx = moved.x_cm - 50
    // 保存の後の内容：机は動いた位置、モニターも一緒に動いた位置。PC は、その後に床 (300, 150) へ動かした
    const next = graph()
    next.furniture = next.furniture.map((f) => (f.id === 1 ? { ...f, x_cm: moved.x_cm } : f))
    next.items = next.items.map((i) =>
      i.id === 1 ? { ...i, plan_x_cm: 300, plan_y_cm: 150 } : i.id === 2 ? { ...i, plan_x_cm: 140 + dx } : i,
    )
    rerenderWith(next)
    await waitFor(() => expect(nodeOf(container, 'furniture-1').style.transform).toContain(`${(50 + dx) * 2}px`))
    const pc1 = nodeOf(container, 'item-1').style.transform
    const monitor1 = nodeOf(container, 'item-2').style.transform
    fireEvent.keyDown(nodeOf(container, 'furniture-1'), { key: 'ArrowDown' })
    await waitFor(() => expect(nodeOf(container, 'item-2').style.transform).not.toBe(monitor1))
    expect(nodeOf(container, 'item-1').style.transform).toBe(pc1)
  })

  test('選択を外から渡すと、箱の選ばれた状態が合う（null で外れる）。外れた後に同じ箱を選び直せる', async () => {
    const onSelectionChange = vi.fn()
    const ui = (selection: PlanSelection | null) => (
      <div style={{ width: 800, height: 600 }}>
        <Plan plan={toPlan(graph(), 1)} onMove={() => true} selection={selection} onSelectionChange={onSelectionChange} />
      </div>
    )
    const { container, rerender } = render(ui({ type: 'furniture', id: 2 }))
    await waitFor(() => expect(nodeOf(container, 'furniture-2')).toHaveClass('selected'))
    rerender(ui(null))
    await waitFor(() => expect(nodeOf(container, 'furniture-2')).not.toHaveClass('selected'))
    const shelf = nodeOf(container, 'furniture-2')
    shelf.focus()
    fireEvent.keyDown(shelf, { key: 'Enter' })
    expect(onSelectionChange).toHaveBeenLastCalledWith({ type: 'furniture', id: 2 })
  })

  test('箱を押すと（引かずに離す）、onPick で選んだものを伝える。部屋の枠を押しても伝えない', async () => {
    const onPick = vi.fn()
    const { container } = render(
      <div style={{ width: 800, height: 600 }}>
        <Plan plan={toPlan(graph(), 1)} onMove={() => true} onPick={onPick} />
      </div>,
    )
    fireEvent.click(nodeOf(container, 'item-3'))
    expect(onPick).toHaveBeenLastCalledWith({ type: 'item', id: 3 })
    fireEvent.click(nodeOf(container, 'furniture-2'))
    expect(onPick).toHaveBeenLastCalledWith({ type: 'furniture', id: 2 })
    fireEvent.click(nodeOf(container, 'room'))
    expect(onPick).toHaveBeenCalledTimes(2)
  })

  // 図の空いた所を押したら、何を選んでいても、選ぶのをやめる（設計書 5.15。詳細の「選ぶのをやめる」のボタンの代わり）。
  // 部屋に無い実物・ケーブルを選んでいるとき、図には null が渡る（それでも伝える）
  test.each<[string, PlanSelection | null]>([
    ['家具', { type: 'furniture', id: 2 }],
    ['実物', { type: 'item', id: 3 }],
    ['部屋に無い実物・ケーブル（図には null）', null],
  ])('空いた所（部屋の外の地、部屋の床）を押すと、onSelectionChange(null)（%s）', (_name, selection) => {
    const onSelectionChange = vi.fn()
    const { container } = render(
      <div style={{ width: 800, height: 600 }}>
        <Plan plan={toPlan(graph(), 1)} onMove={() => true} selection={selection} onSelectionChange={onSelectionChange} />
      </div>,
    )
    fireEvent.click(container.querySelector<HTMLElement>('.react-flow__pane')!)
    expect(onSelectionChange).toHaveBeenLastCalledWith(null)
    onSelectionChange.mockClear()
    fireEvent.click(nodeOf(container, 'room'))
    expect(onSelectionChange).toHaveBeenLastCalledWith(null)
  })

  test('実物を選んでも、その線は実物の箱より上に上がらない（箱の上を線が横切らない）', async () => {
    const { container } = renderPlan()
    const pc = nodeOf(container, 'item-1')
    pc.focus()
    fireEvent.keyDown(pc, { key: 'Enter' })
    await waitFor(() => expect(pc).toHaveClass('selected'))
    const edge = container.querySelector<SVGElement>('.react-flow__edge')!.closest<SVGElement>('svg')!
    expect(Number(edge.style.zIndex)).toBeLessThan(Number(pc.style.zIndex))
  })
})
