// 場所の内容（graph）から、図の箱と線を作る。React Flow に頼らない、純粋な関数だけを置く
import type { Direction, Kind } from '../../definitions/types'
import type { Connection, End, Graph, GraphDefinition, Item, Position } from '../types'
import { cableLabel, itemTitle } from './labels'

export type BoxPort = {
  portId: number
  label: string
  shape: string
  gender: string
  direction: Direction
  // このポートの結線（無ければ null）。1 つのポートに結線は 1 つ
  connectionId: number | null
}

export type Box = { itemId: number; title: string; kind: Kind; x: number; y: number; ports: BoxPort[] }

// 図の 1 本の線。直接の結線（cableItemId は null、connectionIds は 1 つ）か、
// 2 ポートのケーブルをはさんだ 2 つの結線（cableItemId はケーブルの実物、connectionIds は 2 つ）。
// from と to は、どちらも箱の端（ケーブルの線なら、ケーブルの 1 つ目のポートの側が from）
export type Line = {
  key: string
  from: End
  to: End
  cableItemId: number | null
  connectionIds: number[]
  label: string
  warning: 'shape' | 'gender' | null
  directionWarning: boolean
}

// 箱を動かした先（図の座標。小数のことがある）
export type Move = { itemId: number; x: number; y: number }

export const nodeId = (itemId: number): string => `item-${itemId}`
export const handleId = (portId: number): string => `port-${portId}`
// handleId の逆。形が違えば null
export function portIdOfHandle(id: string | null | undefined): number | null {
  const m = /^port-([1-9]\d*)$/.exec(id ?? '')
  return m ? Number(m[1]) : null
}
// nodeId の逆。形が違えば null
export function itemIdOfNode(id: string): number | null {
  const m = /^item-([1-9]\d*)$/.exec(id)
  return m ? Number(m[1]) : null
}

// サーバが受ける位置の範囲（ItemInput::MAX_COORD）
export const MAX_COORD = 100000

// 保存する位置。整数に丸め、±100000 に収める（-0 は 0 にする）
export function layoutPositions(moves: Move[]): Position[] {
  const coord = (v: number) => Math.min(MAX_COORD, Math.max(-MAX_COORD, Math.round(v))) || 0
  return moves.map((m) => ({ id: m.itemId, x: coord(m.x), y: coord(m.y) }))
}

// 図で選んでいるもの（箱か線）。線は Line.key で指す
export type Selection = { type: 'item'; itemId: number } | { type: 'line'; key: string }

// 出力と出力、入力と入力。どちらかが指定なしなら警告しない
export const clashes = (a: Direction, b: Direction) => a !== 'none' && a === b

const endKey = (e: End) => `${e.item_id}:${e.port_id}`

// サーバの内容が壊れている（ありえない）とき
function broken(message: string): never {
  throw new Error(`場所の内容が壊れています: ${message}`)
}

export function toDiagram(graph: Graph): { boxes: Box[]; lines: Line[] } {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const items = new Map<number, { item: Item; definition: GraphDefinition }>()
  for (const item of graph.items) {
    const definition = definitions.get(item.definition_id) ?? broken(`実物 ${item.id} の定義が無い`)
    items.set(item.id, { item, definition })
  }

  // 端（実物とポート）→ 結線。端の実物とポートが、graph にあることを確かめる
  const byEnd = new Map<string, Connection>()
  const directionOf = (e: End): Direction => {
    const found = items.get(e.item_id) ?? broken(`結線の端の実物 ${e.item_id} が無い`)
    const port = found.definition.ports.find((p) => p.id === e.port_id) ?? broken(`実物 ${e.item_id} にポート ${e.port_id} が無い`)
    return port.direction
  }
  for (const c of graph.connections) {
    directionOf(c.a)
    directionOf(c.b)
    byEnd.set(endKey(c.a), c)
    byEnd.set(endKey(c.b), c)
  }

  // ポートがちょうど 2 個で、両方がつながっているケーブル（線にできる候補）
  const candidates = new Map<number, [Connection, Connection]>()
  for (const { item, definition } of items.values()) {
    if (definition.kind !== 'cable' || definition.ports.length !== 2) continue
    const [c0, c1] = definition.ports.map((p) => byEnd.get(endKey({ item_id: item.id, port_id: p.id })))
    if (c0 && c1) candidates.set(item.id, [c0, c1])
  }
  // 相手の端（ケーブルでない側）
  const otherEnd = (c: Connection, itemId: number): End => (c.a.item_id === itemId ? c.b : c.a)
  // 候補のうち、両方の相手が候補でないものだけを線にする（ケーブルどうしをつないだときは、線の端になる箱が無いため）
  const collapsed = new Map<number, [Connection, Connection]>()
  for (const [itemId, pair] of candidates) {
    if (pair.every((c) => !candidates.has(otherEnd(c, itemId).item_id))) collapsed.set(itemId, pair)
  }

  const boxes: Box[] = []
  for (const { item, definition } of items.values()) {
    if (collapsed.has(item.id)) continue
    boxes.push({
      itemId: item.id,
      title: itemTitle(item, definition),
      kind: definition.kind,
      x: item.x,
      y: item.y,
      ports: definition.ports.map((p) => ({
        portId: p.id,
        label: p.label,
        shape: p.shape,
        gender: p.gender,
        direction: p.direction,
        connectionId: byEnd.get(endKey({ item_id: item.id, port_id: p.id }))?.id ?? null,
      })),
    })
  }

  // 線は、結線の id の順（ケーブルの線は、その 2 つの結線のうち先に出てきたほうの場所）
  const lines: Line[] = []
  const done = new Set<number>()
  for (const c of graph.connections) {
    if (done.has(c.id)) continue
    const cableId = [c.a.item_id, c.b.item_id].find((id) => collapsed.has(id))
    if (cableId === undefined) {
      done.add(c.id)
      lines.push({
        key: `c${c.id}`,
        from: c.a,
        to: c.b,
        cableItemId: null,
        connectionIds: [c.id],
        label: '',
        warning: c.warning,
        directionWarning: clashes(directionOf(c.a), directionOf(c.b)),
      })
      continue
    }
    const [c0, c1] = collapsed.get(cableId) ?? broken('ケーブル')
    done.add(c0.id)
    done.add(c1.id)
    const from = otherEnd(c0, cableId)
    const to = otherEnd(c1, cableId)
    const cable = items.get(cableId) ?? broken('ケーブル')
    lines.push({
      key: `k${cableId}`,
      from,
      to,
      cableItemId: cableId,
      connectionIds: [c0.id, c1.id],
      label: cableLabel(cable.item, cable.definition),
      warning: c0.warning ?? c1.warning,
      directionWarning: clashes(directionOf(from), directionOf(to)),
    })
  }

  return { boxes, lines }
}
