import { describe, expect, test } from 'vitest'
import { z } from 'zod/mini'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, placeOf } from '../test/places'
import { Connection, ConnectResult, Graph, Item, Place } from './types'

// サーバ（Task 4〜6 の報告と、api/src/Places のコントローラ）の応答の見本
const place = { id: 3, name: '自宅', item_count: 2, updated_at: '2026-12-23T10:00:00Z' }

const graph = {
  place: { id: 3, name: '自宅' },
  definitions: [
    {
      id: 5,
      kind: 'cable',
      maker: '',
      model: '',
      name: 'DP-HDMI ケーブル',
      cable_length_cm: null,
      ports: [
        { id: 70, port_key: '0123456789abcdef', label: 'P1', shape: 'displayport', gender: 'male', standard: '', direction: 'none' },
        { id: 71, port_key: 'fedcba9876543210', label: 'P2', shape: 'hdmi', gender: 'male', standard: '', direction: 'none' },
      ],
    },
    {
      id: 6,
      kind: 'device',
      maker: 'メーカー',
      model: 'X-1',
      name: 'モニター',
      cable_length_cm: null,
      ports: [{ id: 58, port_key: 'aaaaaaaaaaaaaaaa', label: 'HDMI 1', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.0', direction: 'in' }],
    },
  ],
  items: [
    { id: 20, definition_id: 5, name: null, x: 150, y: 40, cable_length_cm: 180.5 },
    { id: 7, definition_id: 6, name: '居間のモニター', x: -20, y: 0, cable_length_cm: null },
  ],
  connections: [
    { id: 14, a: { item_id: 20, port_id: 71 }, b: { item_id: 7, port_id: 58 }, warning: null },
    { id: 15, a: { item_id: 20, port_id: 70 }, b: { item_id: 7, port_id: 58 }, warning: 'shape' },
    { id: 16, a: { item_id: 20, port_id: 70 }, b: { item_id: 7, port_id: 58 }, warning: 'gender' },
  ],
}

describe('places/types', () => {
  test('場所の一覧と、場所の内容（graph）の見本が通る', () => {
    expect(z.array(Place).safeParse([place]).success).toBe(true)
    const r = Graph.safeParse(graph)
    expect(r.success).toBe(true)
    expect(r.data?.definitions[0].ports[1].direction).toBe('none')
    expect(r.data?.connections[1].warning).toBe('shape')
  })

  test('結線の応答（直接、ケーブルを作ってはさむ）の見本が通る', () => {
    const direct = { connections: [graph.connections[0]], item: null, definition: null }
    expect(ConnectResult.safeParse(direct).success).toBe(true)
    const cable = { connections: graph.connections.slice(0, 2), item: graph.items[0], definition: graph.definitions[0] }
    expect(ConnectResult.safeParse(cable).success).toBe(true)
  })

  test('warning が知らない値、または無いときは、通らない', () => {
    const c = graph.connections[0]
    expect(Connection.safeParse({ ...c, warning: 'direction' }).success).toBe(false)
    expect(Connection.safeParse({ ...c, warning: '' }).success).toBe(false)
    const { warning: _w, ...noWarning } = c
    expect(Connection.safeParse(noWarning).success).toBe(false)
    expect(Graph.safeParse({ ...graph, connections: [{ ...c, warning: 'x' }] }).success).toBe(false)
  })

  test('テストの見本（test/places.ts）も、初めの値のままで通る', () => {
    const g = graphOf({ connections: [connectionOf()] })
    expect(Graph.safeParse(g).success).toBe(true)
    expect(Graph.safeParse(graphOf({ definitions: [graphDefinitionOf(), cableDefinition()] })).success).toBe(true)
    expect(Place.safeParse(placeOf()).success).toBe(true)
    expect(Item.safeParse(itemOf()).success).toBe(true)
    // 既定の結線の両端は、既定の graph の実物と、その定義のポート
    const portIds = (itemId: number) => {
      const item = g.items.find((i) => i.id === itemId)
      return g.definitions.find((d) => d.id === item?.definition_id)?.ports.map((p) => p.id) ?? []
    }
    const c = connectionOf()
    expect(portIds(c.a.item_id)).toContain(c.a.port_id)
    expect(portIds(c.b.item_id)).toContain(c.b.port_id)
  })

  test('形の違うもの（位置が小数、ポートの向きが知らない値、item_count が無い）は、通らない', () => {
    expect(Item.safeParse({ ...graph.items[0], x: 1.5 }).success).toBe(false)
    const def = graph.definitions[1]
    const badPort = { ...def.ports[0], direction: 'both' }
    expect(Graph.safeParse({ ...graph, definitions: [{ ...def, ports: [badPort] }] }).success).toBe(false)
    const { item_count: _c, ...noCount } = place
    expect(Place.safeParse(noCount).success).toBe(false)
  })
})
