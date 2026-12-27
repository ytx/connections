// 左のパネルの「一覧」の行（設計書 5.15）。結線図と配置図で、同じ 1 つの並び：この場所の実物の全部。
// いまの図に出ていない行は薄くし、理由の文を添える。React に頼らない、ただの関数だけを置く
import type { Kind } from '../definitions/types'
import { cableLabel, distanceText, itemTitle, warningTexts } from './diagram/labels'
import { allLines, offDiagram, type DiagramContent } from './diagram/model'
import { toPlan, type PlacedItem, type Plan } from './plan/planModel'
import type { Graph } from './types'

export type ListSort = 'name' | 'kind'

export type ListRow = {
  itemId: number
  kind: Kind
  title: string
  // いまの図に出ている
  shown: boolean
  // 小さな文（出ていない理由、配置図の位置）
  note: string | null
  // ⚠ の読み上げの文（無ければ null）
  warning: string | null
  // 行の右のボタン（結線図は put、配置図は place）
  action: 'put' | 'place' | null
}

export const OFF_DIAGRAM_NOTE = 'この図に無い'
// 線として描くケーブルで、この図に線が無い（両端の実物が、この図に揃っていない）
export const LINE_CABLE_NOTE = '両端がこの図に載ると、線で出ます'
export const WARNING_NOTE = '警告があります'
// 配置図の行の文
export const NOT_PLACED_NOTE = '置いていません'
export const NO_LINE_NOTE = 'この部屋に線がありません'
export const SHORT_CABLE_WARNING = 'ケーブルが短い'

// 名前の順（日本語の並び。数字は数として比べる：「機器 2」は「機器 10」の前）
const collator = new Intl.Collator('ja', { numeric: true })
const KIND_ORDER: Record<Kind, number> = { device: 0, adapter: 1, cable: 2 }

// 並べ替えた新しい配列（渡した配列は変えない）。名前が同じなら id の順（毎回、同じ順になるように）。
// 種類の順は、機器 → アダプタ → ケーブル。同じ種類の中は名前の順
export function sortRows(rows: ListRow[], sort: ListSort): ListRow[] {
  const byName = (a: ListRow, b: ListRow) => collator.compare(a.title, b.title) || a.itemId - b.itemId
  const compare = sort === 'kind' ? (a: ListRow, b: ListRow) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || byName(a, b) : byName
  return [...rows].sort(compare)
}

// 結線図の一覧の行（graph の順）。content は、種類で絞る前の中身（toDiagram の結果）。
// 出ている：箱がある実物と、線として描くケーブル。出ていない行は「この図に無い」と添え、載せられる実物（offDiagram）には put。
// 線として描くケーブルで、この図に線が無いものは「両端がこの図に載ると、線で出ます」（載せるボタンは無い）。
// 警告：警告のある線の両端の実物と、その線のケーブル（線は allLines で 1 回だけ作る。実物ごとに作り直さない）
export function diagramRows(graph: Graph, content: DiagramContent, diagramId: number): ListRow[] {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const shown = new Set<number>(content.boxes.map((b) => b.itemId))
  for (const line of content.lines) if (line.cableItemId !== null) shown.add(line.cableItemId)
  const off = new Set(offDiagram(graph, diagramId).map((i) => i.id))
  const warned = new Set<number>()
  const lineCables = new Set<number>()
  for (const line of allLines(graph)) {
    if (line.cableItemId !== null) lineCables.add(line.cableItemId)
    if (warningTexts(line).length === 0) continue
    warned.add(line.from.item_id)
    warned.add(line.to.item_id)
    if (line.cableItemId !== null) warned.add(line.cableItemId)
  }

  const rows: ListRow[] = []
  for (const item of graph.items) {
    const d = definitions.get(item.definition_id)
    if (!d) continue
    const on = shown.has(item.id)
    rows.push({
      itemId: item.id,
      kind: d.kind,
      // ケーブルは、同じ題名でも見分けられるよう、長さをつける
      title: d.kind === 'cable' ? cableLabel(item, d) : itemTitle(item, d),
      shown: on,
      note: on ? null : lineCables.has(item.id) ? LINE_CABLE_NOTE : OFF_DIAGRAM_NOTE,
      warning: warned.has(item.id) ? WARNING_NOTE : null,
      action: !on && off.has(item.id) ? 'put' : null,
    })
  }
  return rows
}

// 配置図の、置いてある実物の位置の文。「左から 120 cm、奥から 80 cm、0 度、床から 72.5 cm、机の上」
// （部屋の左上が原点。上の辺を「奥」と呼ぶ）
export function positionText(p: PlacedItem): string {
  const { item } = p
  const height = item.height_cm === null ? '高さの指定なし' : `床から ${item.height_cm} cm`
  const on = p.on ? `${p.on.name}の上` : '床'
  return `左から ${item.plan_x_cm} cm、奥から ${item.plan_y_cm} cm、${item.rotation} 度、${height}、${on}`
}

// 配置図の一覧の行（graph の順）。出ている・警告は、種類で絞る前の中身で決める（絞った plan を渡されたら、絞らずに作り直す）。
// 機器・アダプタ：この部屋に置いてあれば出ている（文は位置）。ほかの部屋なら「（部屋）にあります」、どこにも無ければ「置いていません」と place。
// ケーブル：この部屋に線が描かれていれば出ている（文は両端と距離）。無ければ「この部屋に線がありません」。部屋には置けないのでボタンは無い。
// 警告：短いケーブルと、その両端の実物（plan.links を 1 回なめて決める）
export function planRows(graph: Graph, plan: Plan, roomId: number): ListRow[] {
  const whole = plan.only === null ? plan : toPlan(graph, roomId, null)
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const roomNames = new Map(graph.rooms.map((r) => [r.id, r.name]))
  const placed = new Map(whole.placed.map((p) => [p.item.id, p]))
  const cableLinks = new Map<number, (typeof whole.links)[number]>()
  const warned = new Set<number>()
  for (const link of whole.links) {
    if (link.cableItemId !== null && !cableLinks.has(link.cableItemId)) cableLinks.set(link.cableItemId, link)
    if (!link.short) continue
    warned.add(link.fromItemId)
    warned.add(link.toItemId)
    if (link.cableItemId !== null) warned.add(link.cableItemId)
  }
  const titleOf = (itemId: number) => placed.get(itemId)?.title ?? '？'

  const rows: ListRow[] = []
  for (const item of graph.items) {
    const d = definitions.get(item.definition_id)
    if (!d) continue
    const warning = warned.has(item.id) ? SHORT_CABLE_WARNING : null
    if (d.kind === 'cable') {
      const link = cableLinks.get(item.id)
      rows.push({
        itemId: item.id,
        kind: d.kind,
        title: cableLabel(item, d),
        shown: link !== undefined,
        // 長さの分からないケーブル（名前にも長さが入らない）は、そのことを添える
        note: link
          ? `${titleOf(link.fromItemId)} — ${titleOf(link.toItemId)}、${distanceText(link.distance_cm)}${link.length_cm === null ? '、長さの指定なし' : ''}`
          : NO_LINE_NOTE,
        warning,
        action: null,
      })
      continue
    }
    const here = placed.get(item.id)
    const elsewhere = here === undefined && item.room_id !== null && item.room_id !== roomId ? (roomNames.get(item.room_id) ?? null) : null
    rows.push({
      itemId: item.id,
      kind: d.kind,
      title: itemTitle(item, d),
      shown: here !== undefined,
      note: here ? positionText(here) : elsewhere !== null ? `${elsewhere}にあります` : NOT_PLACED_NOTE,
      warning,
      action: here === undefined && elsewhere === null ? 'place' : null,
    })
  }
  return rows
}
