import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import type { Graph } from '../types'
import Plan from './Plan'
import { toPlan } from './planModel'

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

function renderPlan() {
  const onMove = vi.fn()
  const onSelectionChange = vi.fn()
  const r = render(
    <div style={{ width: 800, height: 600 }}>
      <Plan plan={toPlan(graph(), 1)} onMove={onMove} onSelectionChange={onSelectionChange} />
    </div>,
  )
  return { ...r, onMove, onSelectionChange }
}

const nodesOf = (container: HTMLElement, type: string) => [...container.querySelectorAll<HTMLElement>(`.react-flow__node-${type}`)]
const nodeOf = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!

describe('Plan', () => {
  test('部屋の枠が 1 つ、家具が 2 つ、実物が 4 つ。名前が出る', () => {
    const { container } = renderPlan()
    expect(screen.getByRole('region', { name: '配置図' })).toBeInTheDocument()
    expect(nodesOf(container, 'room')).toHaveLength(1)
    expect(nodesOf(container, 'furniture').map((n) => n.textContent)).toEqual(['机', '棚'])
    expect(nodesOf(container, 'planItem').map((n) => n.textContent)).toEqual(['PC', 'モニター', 'ルーター', 'NAS'])
    expect(nodesOf(container, 'planItem').map((n) => n.getAttribute('aria-label'))).toEqual(['実物: PC', '実物: モニター', '実物: ルーター', '実物: NAS'])
    // 部屋の枠は、選べず、Tab で止まらない
    expect(nodesOf(container, 'room')[0]).not.toHaveAttribute('tabindex', '0')
    // 「React Flow」の表示は残す
    expect(container.querySelector('.react-flow__attribution')).not.toBeNull()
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
})
