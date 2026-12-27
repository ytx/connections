import { act, renderHook } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { handleId, nodeId, toDiagram, type Line } from './model'
import { useConnecting } from './useConnecting'

// 1 PC、2 モニター、3 予備の PC、4 ケーブル（1 と 2 のあいだ。線 k4）。
// 結線 1、2 はケーブル 4 をはさむ（PC の HDMI 出力 − モニターの HDMI 入力）。結線 3 は直接（予備の PC の LAN − モニターの USB-C。線 c3）。
// 空いている端子：PC の LAN（1/12）、予備の PC の HDMI 出力（3/11）
const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3 }), itemOf({ id: 4, definition_id: 3 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 } }),
  ],
})
const { boxes, lines } = toDiagram(graph, 1)
const lineOf = (key: string) => lines.find((l) => l.key === key)!
// React Flow の線（Diagram と同じ形。source が from、target が to）
const edgeOf = (line: Line) => ({
  id: line.key,
  source: nodeId(line.from.item_id),
  sourceHandle: handleId(line.from.port_id),
  target: nodeId(line.to.item_id),
  targetHandle: handleId(line.to.port_id),
  data: { line },
})
// 付け替えの間に React Flow が渡す結線：動かす側に、放した端子。残る側は、元の端
function moved(line: Line, end: 'from' | 'to', to: { item_id: number; port_id: number }) {
  const at = { node: nodeId(to.item_id), handle: handleId(to.port_id) }
  const fixed = end === 'from' ? line.to : line.from
  const stay = { node: nodeId(fixed.item_id), handle: handleId(fixed.port_id) }
  return end === 'from'
    ? { source: at.node, sourceHandle: at.handle, target: stay.node, targetHandle: stay.handle }
    : { source: stay.node, sourceHandle: stay.handle, target: at.node, targetHandle: at.handle }
}
// 掴んだ端と、React Flow の onReconnectStart の handleType（掴んだ端の反対＝残る側の端子の種類）
const handleTypeOf = (end: 'from' | 'to') => (end === 'from' ? 'target' : 'source')

function setup() {
  const onConnect = vi.fn()
  const onReplug = vi.fn()
  const r = renderHook(() => useConnecting(boxes, onConnect, onReplug))
  const grab = (line: Line, end: 'from' | 'to') =>
    act(() => r.result.current.reconnectStart(new MouseEvent('mousedown'), edgeOf(line), handleTypeOf(end)))
  return { ...r, onConnect, onReplug, grab }
}

describe('useConnecting：線の端の付け替え', () => {
  test('付け替えの間は、残る側がふさがっていても、動かす側が空いていれば、つなげる。ふさがっている端子へは、つなげない', () => {
    const r = setup()
    const k4 = lineOf('k4')
    // 付け替えていないときは、両端が空いていることを求める（残る側はふさがっている）
    expect(r.result.current.isValidConnection(moved(k4, 'from', { item_id: 3, port_id: 11 }))).toBe(false)
    r.grab(k4, 'from')
    expect(r.result.current.isValidConnection(moved(k4, 'from', { item_id: 3, port_id: 11 }))).toBe(true)
    // モニターの USB-C は、結線 3 でふさがっている
    expect(r.result.current.isValidConnection(moved(k4, 'from', { item_id: 2, port_id: 22 }))).toBe(false)
    act(() => r.result.current.reconnect(edgeOf(k4), moved(k4, 'from', { item_id: 3, port_id: 11 })))
    expect(r.onReplug).toHaveBeenCalledWith(k4, 'from', { item_id: 3, port_id: 11 })
    expect(r.onConnect).not.toHaveBeenCalled()
    // 放し終えたら、いつもの決まりに戻る
    act(() => r.result.current.reconnectEnd())
    expect(r.result.current.isValidConnection(moved(k4, 'from', { item_id: 3, port_id: 11 }))).toBe(false)
  })

  test('動かす側が、元の端子に戻るのは、つなげる。何も送らない', () => {
    const r = setup()
    const k4 = lineOf('k4')
    r.grab(k4, 'to')
    expect(r.result.current.isValidConnection(moved(k4, 'to', k4.to))).toBe(true)
    act(() => r.result.current.reconnect(edgeOf(k4), moved(k4, 'to', k4.to)))
    expect(r.onReplug).not.toHaveBeenCalled()
  })

  test('直接の線では、残る側と同じ実物の端子へは、つなげない。別の実物の空いた端子へは、つなげる', () => {
    const r = setup()
    const c3 = lineOf('c3')
    r.grab(c3, 'to')
    const stay = c3.from
    const sameItem = boxes.find((b) => b.itemId === stay.item_id)!.ports.find((p) => p.connectionId === null)!
    expect(r.result.current.isValidConnection(moved(c3, 'to', { item_id: stay.item_id, port_id: sameItem.portId }))).toBe(false)
    expect(r.result.current.isValidConnection(moved(c3, 'to', { item_id: 1, port_id: 12 }))).toBe(true)
    act(() => r.result.current.reconnect(edgeOf(c3), moved(c3, 'to', { item_id: 1, port_id: 12 })))
    expect(r.onReplug).toHaveBeenCalledWith(c3, 'to', { item_id: 1, port_id: 12 })
  })

  test('ケーブルの線では、反対側の機器と同じ機器の、別の端子へも挿せる（残る側はケーブル）', () => {
    const r = setup()
    const k4 = lineOf('k4')
    // to（モニターの側）を、from と同じ PC の LAN へ
    r.grab(k4, 'to')
    expect(r.result.current.isValidConnection(moved(k4, 'to', { item_id: 1, port_id: 12 }))).toBe(true)
  })
})
