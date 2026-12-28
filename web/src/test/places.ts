import type { Connection, DiagramItem, Furniture, Graph, GraphDefinition, GraphPort, Item, Place, Room } from '../places/types'

// 場所の画面のテストで使う、応答の例。初めの値だけで、スキーマを通る、つじつまの合った内容になる。
// graphOf() の既定は「自宅」に、機器 2 台（PC と モニター）と、その定義。結線は無い。
// connectionOf() の既定は、その 2 台の HDMI どうし（PC の 11 → モニターの 21）。
// warning はサーバが計算するもので、既定は null（ポートの形とオス・メスからは計算しない）
// 部屋と家具は、既定では無い（rooms、furniture は空）。実物は、既定では置いていない（room_id が null）。
// roomOf() の既定は「書斎」400 × 300、furnitureOf() の既定は、その部屋の「机」（50, 50）120 × 60。
// 結線図は、既定では「全体」（id 1）の 1 枚。diagram_items を渡さなければ、すべての実物が「全体」に載り、
// 位置は、並びの順に (0, 0)、(300, 0)、(600, 0)…（onDiagram() で、位置や図を決めて渡せる）
// 線のずれ（diagram_lines）は、既定では無い

export function placeOf(over: Partial<Place> = {}): Place {
  return { id: 1, name: '自宅', item_count: 0, updated_at: '2026-01-01T12:00:00Z', share_token: null, ...over }
}

const portOf = (id: number, label: string, over: Partial<GraphPort> = {}): GraphPort => ({
  id,
  port_key: `${String(id).padStart(4, '0')}abcdefabcdef`,
  label,
  shape: 'hdmi',
  gender: 'female',
  standard: '',
  direction: 'none',
  ...over,
})

// 既定は、定義 1（PC。ポート 11 HDMI 出力、12 LAN）
export function graphDefinitionOf(over: Partial<GraphDefinition> = {}): GraphDefinition {
  return {
    id: 1,
    kind: 'device',
    maker: 'メーカー',
    model: 'PC-1',
    name: 'パソコン',
    cable_length_cm: null,
    width_cm: null,
    depth_cm: null,
    height_cm: null,
    ports: [
      portOf(11, 'HDMI 出力', { standard: 'HDMI 2.0', direction: 'out' }),
      portOf(12, 'LAN', { shape: 'rj45' }),
    ],
    ...over,
  }
}

// 定義 2（モニター。ポート 21 HDMI 入力、22 USB-C）
export const monitorDefinition = (): GraphDefinition =>
  graphDefinitionOf({
    id: 2,
    model: 'MON-27',
    name: 'モニター',
    ports: [portOf(21, 'HDMI 入力', { direction: 'in' }), portOf(22, 'USB-C', { shape: 'usb-c' })],
  })

// 定義 3（HDMI ケーブル。ポート 31、32 はどちらもオス）。graphOf の既定には入れない
export const cableDefinition = (): GraphDefinition =>
  graphDefinitionOf({
    id: 3,
    kind: 'cable',
    maker: '',
    model: '',
    name: 'HDMI ケーブル',
    cable_length_cm: 150,
    ports: [portOf(31, '端 1', { gender: 'male' }), portOf(32, '端 2', { gender: 'male' })],
  })

// 既定は、実物 1（定義 1 の PC）
export function itemOf(over: Partial<Item> = {}): Item {
  return {
    id: 1,
    definition_id: 1,
    name: null,
    cable_length_cm: null,
    room_id: null,
    plan_x_cm: null,
    plan_y_cm: null,
    rotation: 0,
    height_cm: null,
    ...over,
  }
}

// 既定は、部屋 1（書斎、400 × 300 cm）
export function roomOf(over: Partial<Room> = {}): Room {
  return { id: 1, name: '書斎', width_cm: 400, depth_cm: 300, ...over }
}

// 既定は、部屋 1 の家具 1（机、左上が (50, 50)、120 × 60 cm）
export function furnitureOf(over: Partial<Furniture> = {}): Furniture {
  return { id: 1, room_id: 1, name: '机', x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60, ...over }
}

export function connectionOf(over: Partial<Connection> = {}): Connection {
  return { id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 }, warning: null, ...over }
}

// 結線図に載せる行（既定は「全体」（id 1）の (0, 0)）
export function onDiagram(itemId: number, x = 0, y = 0, diagramId = 1): DiagramItem {
  return { diagram_id: diagramId, item_id: itemId, x, y }
}

export function graphOf(over: Partial<Graph> = {}): Graph {
  const items = over.items ?? [itemOf(), itemOf({ id: 2, definition_id: 2 })]
  return {
    place: { id: 1, name: '自宅' },
    definitions: [graphDefinitionOf(), monitorDefinition()],
    connections: [],
    rooms: [],
    furniture: [],
    diagrams: [{ id: 1, name: '全体' }],
    diagram_lines: [],
    ...over,
    items,
    diagram_items: over.diagram_items ?? items.map((item, i) => onDiagram(item.id, 300 * i, 0)),
  }
}
