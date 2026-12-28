import { describe, expect, test } from 'vitest'
import { z } from 'zod/mini'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, placeOf, roomOf } from '../test/places'
import { Connection, ConnectResult, Furniture, Graph, Item, Place, Room } from './types'

// サーバ（Task 4〜6 の報告と、api/src/Places のコントローラ）の応答の見本
const place = { id: 3, name: '自宅', item_count: 2, updated_at: '2026-12-23T10:00:00Z', share_token: null }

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
      width_cm: null,
      depth_cm: null,
      height_cm: null,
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
      width_cm: 61.2,
      depth_cm: 20,
      height_cm: 45,
      ports: [{ id: 58, port_key: 'aaaaaaaaaaaaaaaa', label: 'HDMI 1', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.0', direction: 'in' }],
    },
  ],
  items: [
    { id: 20, definition_id: 5, name: null, x: 150, y: 40, cable_length_cm: 180.5, room_id: null, plan_x_cm: null, plan_y_cm: null, rotation: 0, height_cm: null },
    { id: 7, definition_id: 6, name: '居間のモニター', x: -20, y: 0, cable_length_cm: null, room_id: 4, plan_x_cm: 120, plan_y_cm: 80, rotation: 90, height_cm: 72.5 },
  ],
  connections: [
    { id: 14, a: { item_id: 20, port_id: 71 }, b: { item_id: 7, port_id: 58 }, warning: null },
    { id: 15, a: { item_id: 20, port_id: 70 }, b: { item_id: 7, port_id: 58 }, warning: 'shape' },
    { id: 16, a: { item_id: 20, port_id: 70 }, b: { item_id: 7, port_id: 58 }, warning: 'gender' },
  ],
  rooms: [{ id: 4, name: '書斎', width_cm: 400, depth_cm: 300 }],
  furniture: [{ id: 9, room_id: 4, name: '机', x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 }],
  diagrams: [
    { id: 2, name: '全体' },
    { id: 5, name: '書斎' },
  ],
  diagram_items: [
    { diagram_id: 2, item_id: 7, x: -20, y: 0 },
    { diagram_id: 2, item_id: 20, x: 150, y: 40 },
    { diagram_id: 5, item_id: 7, x: 10, y: 10 },
  ],
  diagram_lines: [
    { diagram_id: 2, connection_id: 14, dx: 16 },
    { diagram_id: 5, connection_id: 14, dx: -8 },
  ],
}

describe('places/types', () => {
  test('場所の一覧と、場所の内容（graph）の見本が通る', () => {
    expect(z.array(Place).safeParse([place]).success).toBe(true)
    const r = Graph.safeParse(graph)
    expect(r.success).toBe(true)
    expect(r.data?.definitions[0].ports[1].direction).toBe('none')
    expect(r.data?.connections[1].warning).toBe('shape')
    expect(r.data?.diagrams.map((d) => d.name)).toEqual(['全体', '書斎'])
    expect(r.data?.diagram_items[2]).toEqual({ diagram_id: 5, item_id: 7, x: 10, y: 10 })
    expect(r.data?.diagram_lines[1]).toEqual({ diagram_id: 5, connection_id: 14, dx: -8 })
    // 結線図での位置は、図の行（diagram_items）だけが持つ。実物に x、y が付いて来ても、スキーマに無いキーとして捨てる
    expect(r.data?.items[0]).not.toHaveProperty('x')
  })

  test('部屋、家具、実物の置き場所、定義の大きさのある graph が通る', () => {
    const r = Graph.safeParse(graph)
    expect(r.success).toBe(true)
    expect(r.data?.rooms[0]).toEqual({ id: 4, name: '書斎', width_cm: 400, depth_cm: 300 })
    expect(r.data?.furniture[0].room_id).toBe(4)
    expect(r.data?.items[1]).toMatchObject({ room_id: 4, plan_x_cm: 120, plan_y_cm: 80, rotation: 90, height_cm: 72.5 })
    expect(r.data?.definitions[1]).toMatchObject({ width_cm: 61.2, depth_cm: 20, height_cm: 45 })
  })

  test('向きが 0、90、180、270 のほか、rooms や furniture が無い、実物の置き場所のキーが無い → 通らない', () => {
    const placed = graph.items[1]
    for (const rotation of [45, -90, 360, '90']) {
      expect(Item.safeParse({ ...placed, rotation }).success).toBe(false)
    }
    for (const rotation of [0, 90, 180, 270]) {
      expect(Item.safeParse({ ...placed, rotation }).success).toBe(true)
    }
    const { rooms: _r, ...noRooms } = graph
    expect(Graph.safeParse(noRooms).success).toBe(false)
    const { furniture: _f, ...noFurniture } = graph
    expect(Graph.safeParse(noFurniture).success).toBe(false)
    const { room_id: _id, ...noRoomId } = placed
    expect(Item.safeParse(noRoomId).success).toBe(false)
    const { width_cm: _w, ...noWidth } = graph.definitions[1]
    expect(Graph.safeParse({ ...graph, definitions: [noWidth] }).success).toBe(false)
    expect(Room.safeParse({ ...graph.rooms[0], width_cm: 400.5 }).success).toBe(false)
    expect(Furniture.safeParse({ ...graph.furniture[0], x_cm: null }).success).toBe(false)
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
    // 既定の実物は置いていない。既定の graph の部屋と家具は空
    expect(itemOf()).toMatchObject({ room_id: null, plan_x_cm: null, plan_y_cm: null, rotation: 0, height_cm: null })
    expect(g.rooms).toEqual([])
    expect(g.furniture).toEqual([])
    expect(Room.safeParse(roomOf()).success).toBe(true)
    expect(Furniture.safeParse(furnitureOf()).success).toBe(true)
    expect(Graph.safeParse(graphOf({ rooms: [roomOf()], furniture: [furnitureOf()] })).success).toBe(true)
    // 既定の結線の両端は、既定の graph の実物と、その定義のポート
    const portIds = (itemId: number) => {
      const item = g.items.find((i) => i.id === itemId)
      return g.definitions.find((d) => d.id === item?.definition_id)?.ports.map((p) => p.id) ?? []
    }
    const c = connectionOf()
    expect(portIds(c.a.item_id)).toContain(c.a.port_id)
    expect(portIds(c.b.item_id)).toContain(c.b.port_id)
  })

  test('形の違うもの（図の上の位置が小数、図が無い、線のずれが無い・小数、ポートの向きが知らない値、item_count が無い）は、通らない', () => {
    expect(Graph.safeParse({ ...graph, diagram_items: [{ ...graph.diagram_items[0], x: 1.5 }] }).success).toBe(false)
    const { diagrams: _d, ...noDiagrams } = graph
    expect(Graph.safeParse(noDiagrams).success).toBe(false)
    const { diagram_items: _i, ...noRows } = graph
    expect(Graph.safeParse(noRows).success).toBe(false)
    // 線のずれは必須。小数のずれは通らない
    const { diagram_lines: _l, ...noLines } = graph
    expect(Graph.safeParse(noLines).success).toBe(false)
    expect(Graph.safeParse({ ...graph, diagram_lines: [{ ...graph.diagram_lines[0], dx: 1.5 }] }).success).toBe(false)
    const def = graph.definitions[1]
    const badPort = { ...def.ports[0], direction: 'both' }
    expect(Graph.safeParse({ ...graph, definitions: [{ ...def, ports: [badPort] }] }).success).toBe(false)
    const { item_count: _c, ...noCount } = place
    expect(Place.safeParse(noCount).success).toBe(false)
  })
})
