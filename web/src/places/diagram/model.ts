// 場所の内容（graph）から、図の箱と線を作る。React Flow に頼らない、純粋な関数だけを置く
import { clashWord } from '../../definitions/directionWords'
import { portNames } from '../../definitions/portNames'
import type { Direction, Kind } from '../../definitions/types'
import { dimmed, familiesOf, type Family } from '../families'
import type { Connection, End, Graph, GraphDefinition, Item, Position } from '../types'
import { cableLabel, itemTitle } from './labels'

export type BoxPort = {
  portId: number
  // 表示する名前（名前の無いポートは、形と向きから作った名前。definitions/portNames.ts）
  label: string
  // 利用者が名前を付けたポートか（false なら label は作った名前。箱では、横の形の文字を重ねて出さない）
  named: boolean
  shape: string
  gender: string
  direction: Direction
  // このポートの結線（無ければ null）。1 つのポートに結線は 1 つ
  connectionId: number | null
  // 種類で絞っているとき、この端子の形がその仲間でなく、見えている線・印の端でもない（薄く描く。narrow が付ける）
  dim?: boolean
}

// dim：種類で絞っているとき、その仲間の端子を持たず、見えている線・印の端でもない（薄く描く。消さない。narrow が付ける）
export type Box = { itemId: number; title: string; kind: Kind; x: number; y: number; ports: BoxPort[]; dim?: boolean }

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
  // 出力どうし・入力どうしの線なら、ぶつかっている向きの言葉（「ホスト」「入力」など。clashWord）。そうでなければ null
  directionWarning: string | null
  // 線の仲間（種類で絞る）。両端の箱の端子の形の仲間。両端で違えば両方（FAMILIES の順）
  families: Family[]
  // その図の、その線の縦の線分のずれ（利用者が引っ張った量。図の座標。無ければ 0）。
  // 図によらない線（allLines）では、いつも 0
  shift: number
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

// 図で選んでいるもの（箱、線、相手がこの図に無い線の印）。線は Line.key、印は Stub.key で指す
export type Selection = { type: 'item'; itemId: number } | { type: 'line'; key: string } | { type: 'stub'; key: string }

// 選んでいるものを見分ける文字（Editor の useSelection と、一覧の「選んでいる行」の印で共用）
export const selectionKey = (s: Selection): string => (s.type === 'item' ? `i${s.itemId}` : s.key)

// 出力と出力、入力と入力なら、ぶつかっている向きの言葉（両端の形に合った言葉。definitions/directionWords.ts）。
// どちらかが指定なしなら、警告しない（null）
export function directionClash(a: Direction, shapeA: string, b: Direction, shapeB: string): string | null {
  return a !== 'none' && a === b ? clashWord(shapeA, shapeB, a) : null
}

const endKey = (e: End) => `${e.item_id}:${e.port_id}`

// サーバの内容が壊れている（ありえない）とき
function broken(message: string): never {
  throw new Error(`場所の内容が壊れています: ${message}`)
}

// 相手がこの図に無い線の印（設計書 5.6）。線の、図に載っている側の端子（itemId、portId）に出す。
// 相手は、線の反対側の箱（線になるケーブルをはさんでいれば、その先）。diagramIds は、相手が載っている図（id の順。無ければ空）
// families は、元の線の仲間（種類で絞るとき、線と同じに絞る）
export type Stub = {
  key: string
  itemId: number
  portId: number
  other: { itemId: number; title: string; diagramIds: number[] }
  families: Family[]
}

// 印の key（印のある、図に載っている側の端子）。詳細の「つながり」が、行から印を探すのにも使う
export const stubKey = (itemId: number, portId: number): string => `s${itemId}-${portId}`

type Analysis = {
  items: Map<number, { item: Item; definition: GraphDefinition }>
  byEnd: Map<string, Connection>
  // 線として描くケーブル（図によらない）→ その 2 つの結線（ケーブルのポートの並びの順）
  collapsed: Map<number, [Connection, Connection]>
  directionOf: (e: End) => Direction
  shapeOf: (e: End) => string
}

// 図によらない部分（実物と定義、端ごとの結線、線として描くケーブル）。内容が壊れていれば投げる
function analyze(graph: Graph): Analysis {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const items = new Map<number, { item: Item; definition: GraphDefinition }>()
  for (const item of graph.items) {
    const definition = definitions.get(item.definition_id) ?? broken(`実物 ${item.id} の定義が無い`)
    items.set(item.id, { item, definition })
  }

  // 端（実物とポート）→ 結線。端の実物とポートが、graph にあることを確かめる
  const byEnd = new Map<string, Connection>()
  const portOf = (e: End) => {
    const found = items.get(e.item_id) ?? broken(`結線の端の実物 ${e.item_id} が無い`)
    return found.definition.ports.find((p) => p.id === e.port_id) ?? broken(`実物 ${e.item_id} にポート ${e.port_id} が無い`)
  }
  const directionOf = (e: End): Direction => portOf(e).direction
  const shapeOf = (e: End): string => portOf(e).shape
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
  // 候補のうち、両方の相手が候補でないものだけを線にする（ケーブルどうしをつないだときは、線の端になる箱が無いため）
  const collapsed = new Map<number, [Connection, Connection]>()
  for (const [itemId, pair] of candidates) {
    if (pair.every((c) => !candidates.has(otherEnd(c, itemId).item_id))) collapsed.set(itemId, pair)
  }
  return { items, byEnd, collapsed, directionOf, shapeOf }
}

// 相手の端（itemId でない側）
const otherEnd = (c: Connection, itemId: number): End => (c.a.item_id === itemId ? c.b : c.a)

// 1 枚の結線図の箱、線、相手の印（設計書 5.6）。図に載っているかは、diagram_items の行があるかで決める。
// - 箱：その図に行がある実物（線として描くケーブルは、行があっても箱にしない）。位置は、その図の行の位置。
// - 線：両端の箱が、どちらもその図にあるとき。2 ポートで両端がつながったケーブルは、行が無くても、1 本の線。
// - 印：片方の箱だけがその図にあるとき、その箱の端子に。どちらも無ければ、何も出さない
export function toDiagram(graph: Graph, diagramId: number): { boxes: Box[]; lines: Line[]; stubs: Stub[] } {
  const analysis = analyze(graph)
  const { items, byEnd, collapsed } = analysis
  const positions = new Map<number, { x: number; y: number }>()
  const diagramsOf = new Map<number, number[]>()
  for (const row of graph.diagram_items) {
    if (row.diagram_id === diagramId) positions.set(row.item_id, { x: row.x, y: row.y })
    diagramsOf.set(row.item_id, [...(diagramsOf.get(row.item_id) ?? []), row.diagram_id].sort((a, b) => a - b))
  }
  const shown = (itemId: number) => positions.has(itemId) && !collapsed.has(itemId)
  // その図の線のずれ（結線の id → dx）
  const shifts = new Map<number, number>()
  for (const row of graph.diagram_lines) if (row.diagram_id === diagramId) shifts.set(row.connection_id, row.dx)

  const boxes: Box[] = []
  for (const { item, definition } of items.values()) {
    const at = positions.get(item.id)
    if (!at || !shown(item.id)) continue
    const names = portNames(definition.ports)
    boxes.push({
      itemId: item.id,
      title: itemTitle(item, definition),
      kind: definition.kind,
      x: at.x,
      y: at.y,
      ports: definition.ports.map((p, i) => ({
        portId: p.id,
        label: names[i],
        named: p.label.trim() !== '',
        shape: p.shape,
        gender: p.gender,
        direction: p.direction,
        connectionId: byEnd.get(endKey({ item_id: item.id, port_id: p.id }))?.id ?? null,
      })),
    })
  }

  // 片方の端だけが図にあるとき、その端に印を出す
  const stubs: Stub[] = []
  const stubAt = (here: End, there: End, families: Family[]) => {
    const other = items.get(there.item_id) ?? broken('相手')
    stubs.push({
      key: stubKey(here.item_id, here.port_id),
      itemId: here.item_id,
      portId: here.port_id,
      other: { itemId: there.item_id, title: itemTitle(other.item, other.definition), diagramIds: diagramsOf.get(there.item_id) ?? [] },
      families,
    })
  }
  // 両端が図にあれば線、片方だけなら印
  const lines: Line[] = []
  const add = (line: Line) => {
    const a = shown(line.from.item_id)
    const b = shown(line.to.item_id)
    // ずれは、線の結線のどれかの行（2 つあれば、先の結線のもの）
    const id = line.connectionIds.find((c) => shifts.has(c))
    if (a && b) lines.push(id === undefined ? line : { ...line, shift: shifts.get(id) ?? 0 })
    else if (a) stubAt(line.from, line.to, line.families)
    else if (b) stubAt(line.to, line.from, line.families)
  }

  eachLine(graph, analysis, add)

  return { boxes, lines, stubs }
}

// 場所の結線を、図の 1 本の線にして、順に渡す（図によらない）。
// 線は、結線の id の順（ケーブルの線は、その 2 つの結線のうち先に出てきたほうの場所）
function eachLine(graph: Graph, { items, collapsed, directionOf, shapeOf }: Analysis, add: (line: Line) => void) {
  const familiesAt = (a: End, b: End) => familiesOf([shapeOf(a), shapeOf(b)])
  const directionWarningAt = (a: End, b: End) => directionClash(directionOf(a), shapeOf(a), directionOf(b), shapeOf(b))
  const done = new Set<number>()
  for (const c of graph.connections) {
    if (done.has(c.id)) continue
    const cableId = [c.a.item_id, c.b.item_id].find((id) => collapsed.has(id))
    if (cableId === undefined) {
      done.add(c.id)
      add({
        key: `c${c.id}`,
        from: c.a,
        to: c.b,
        cableItemId: null,
        connectionIds: [c.id],
        label: '',
        warning: c.warning,
        directionWarning: directionWarningAt(c.a, c.b),
        families: familiesAt(c.a, c.b),
        shift: 0,
      })
      continue
    }
    const [c0, c1] = collapsed.get(cableId) ?? broken('ケーブル')
    done.add(c0.id)
    done.add(c1.id)
    const from = otherEnd(c0, cableId)
    const to = otherEnd(c1, cableId)
    const cable = items.get(cableId) ?? broken('ケーブル')
    add({
      key: `k${cableId}`,
      from,
      to,
      cableItemId: cableId,
      connectionIds: [c0.id, c1.id],
      label: cableLabel(cable.item, cable.definition),
      warning: c0.warning ?? c1.warning,
      directionWarning: directionWarningAt(from, to),
      families: familiesAt(from, to),
      shift: 0,
    })
  }
}

// 場所のすべての線（図によらない。配置図が、結線図と同じ 1 本の線の決まりで使う）
export function allLines(graph: Graph): Line[] {
  const lines: Line[] = []
  eachLine(graph, analyze(graph), (line) => lines.push(line))
  return lines
}

// その図に載っていない実物（一覧の下の「部屋の実物をまとめて載せる」で、この図に載せられるもの）。並びは graph の順。
// 線として描くケーブルは入れない（載せても箱にならない。両端の箱を載せれば、線として出る）
export function offDiagram(graph: Graph, diagramId: number): Item[] {
  const { collapsed } = analyze(graph)
  const on = new Set(graph.diagram_items.filter((r) => r.diagram_id === diagramId).map((r) => r.item_id))
  return graph.items.filter((i) => !on.has(i.id) && !collapsed.has(i.id))
}

export type DiagramContent = { boxes: Box[]; lines: Line[]; stubs: Stub[] }

// 種類で絞った図（設計書 5.6）。only が null なら、同じものを返す。
// その仲間でない線と印は、除く（描かない）。箱は消さず、位置も変えない。
// 薄く描く（dim）のは、その仲間の形を持たず、見えている線・印の端でもない端子と箱（families.ts の dimmed）
export function narrow(content: DiagramContent, only: Family | null): DiagramContent {
  if (only === null) return content
  const lines = content.lines.filter((l) => l.families.includes(only))
  const stubs = content.stubs.filter((s) => s.families.includes(only))
  const endItems = new Set<number>()
  const endPorts = new Set<string>()
  const addEnd = (itemId: number, portId: number) => {
    endItems.add(itemId)
    endPorts.add(endKey({ item_id: itemId, port_id: portId }))
  }
  for (const l of lines) {
    addEnd(l.from.item_id, l.from.port_id)
    addEnd(l.to.item_id, l.to.port_id)
  }
  for (const s of stubs) addEnd(s.itemId, s.portId)
  return {
    boxes: content.boxes.map((box) => {
      const ports = box.ports.map((p) => ({
        ...p,
        dim: dimmed(only, [p.shape], endPorts.has(endKey({ item_id: box.itemId, port_id: p.portId }))),
      }))
      const dim = dimmed(
        only,
        box.ports.map((p) => p.shape),
        endItems.has(box.itemId),
      )
      return { ...box, ports, dim }
    }),
    lines,
    stubs,
  }
}
