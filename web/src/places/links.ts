// 1 つの実物の「つながり」（詳細に出す、端子ごとの相手。設計書 5.15）。図によらない（種類でも絞らない）。
// 結線図と配置図の詳細が使う。React に頼らない、ただの関数だけを置く
import { portNames } from '../definitions/portNames'
import { itemTitle, warningTexts } from './diagram/labels'
import { allLines } from './diagram/model'
import type { Graph } from './types'

export type ItemLink = {
  // Line.key（図によらない）。同じ実物の 2 つの端子をケーブルでつないだ線は、同じ key の 2 行になる
  key: string
  // この実物の側の端子（id と、箱と同じ作り方の名前）
  portId: number
  portLabel: string
  other: { itemId: number; title: string; portLabel: string }
  // 線にはさんだケーブル（線として描くケーブル。label は Line.label＝題名と長さ）。直接の線なら null
  cable: { itemId: number; label: string } | null
  warnings: string[]
}

// 端がこの実物の線（allLines）を、定義の端子の順に。free は、結線の無い端子の数。
// 線として描くケーブルそのもの（どの線の端にもならない）を渡すと、ケーブルの 2 つの端子ごとに 1 行
// （相手は、その線の端の実物。key はその線の key、cable は null、警告はその線の警告）
export function itemLinks(graph: Graph, itemId: number): { links: ItemLink[]; free: number } {
  const item = graph.items.find((i) => i.id === itemId)
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const definition = item && definitions.get(item.definition_id)
  if (!item || !definition) return { links: [], free: 0 }

  const lines = allLines(graph)
  const names = portNames(definition.ports)
  // 相手の端子の名前（相手の定義の、その端子の位置の名前）
  const portLabelOf = (otherId: number, portId: number) => {
    const other = graph.items.find((i) => i.id === otherId)
    const def = other && definitions.get(other.definition_id)
    const index = def?.ports.findIndex((p) => p.id === portId) ?? -1
    return def && index >= 0 ? portNames(def.ports)[index] : '？'
  }
  const titleOf = (otherId: number) => {
    const other = graph.items.find((i) => i.id === otherId)
    const def = other && definitions.get(other.definition_id)
    return other && def ? itemTitle(other, def) : '？'
  }

  const links: ItemLink[] = []
  // 線にまとめたケーブル：1 つ目の端子の側が線の from、2 つ目の側が to（model.ts の eachLine）
  const own = lines.find((l) => l.cableItemId === itemId)
  definition.ports.forEach((port, i) => {
    if (own) {
      const there = i === 0 ? own.from : own.to
      links.push({
        key: own.key,
        portId: port.id,
        portLabel: names[i],
        other: { itemId: there.item_id, title: titleOf(there.item_id), portLabel: portLabelOf(there.item_id, there.port_id) },
        cable: null,
        warnings: warningTexts(own),
      })
      return
    }
    const at = (e: { item_id: number; port_id: number }) => e.item_id === itemId && e.port_id === port.id
    const line = lines.find((l) => at(l.from) || at(l.to))
    if (!line) return
    const there = at(line.from) ? line.to : line.from
    links.push({
      key: line.key,
      portId: port.id,
      portLabel: names[i],
      other: { itemId: there.item_id, title: titleOf(there.item_id), portLabel: portLabelOf(there.item_id, there.port_id) },
      cable: line.cableItemId === null ? null : { itemId: line.cableItemId, label: line.label },
      warnings: warningTexts(line),
    })
  })

  const used = new Set(graph.connections.flatMap((c) => [c.a, c.b]).filter((e) => e.item_id === itemId).map((e) => e.port_id))
  const free = definition.ports.filter((p) => !used.has(p.id)).length
  return { links, free }
}
