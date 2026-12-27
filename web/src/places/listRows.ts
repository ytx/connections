// 左のパネルの「一覧」の行（設計書 5.15）。結線図と配置図で、同じ 1 つの並び：この場所の実物の全部。
// いまの図に出ていない行は薄くし、理由の文を添える。React に頼らない、ただの関数だけを置く
import type { Kind } from '../definitions/types'
import { cableLabel, itemTitle, warningTexts } from './diagram/labels'
import { allLines, offDiagram, type DiagramContent } from './diagram/model'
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
export const WARNING_NOTE = '警告があります'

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
// 警告：警告のある線の両端の実物と、その線のケーブル（線は allLines で 1 回だけ作る。実物ごとに作り直さない）
export function diagramRows(graph: Graph, content: DiagramContent, diagramId: number): ListRow[] {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const shown = new Set<number>(content.boxes.map((b) => b.itemId))
  for (const line of content.lines) if (line.cableItemId !== null) shown.add(line.cableItemId)
  const off = new Set(offDiagram(graph, diagramId).map((i) => i.id))
  const warned = new Set<number>()
  for (const line of allLines(graph)) {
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
      note: on ? null : OFF_DIAGRAM_NOTE,
      warning: warned.has(item.id) ? WARNING_NOTE : null,
      action: !on && off.has(item.id) ? 'put' : null,
    })
  }
  return rows
}
