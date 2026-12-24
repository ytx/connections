import type { Summary } from '../../definitions/types'
import type { Graph, Item } from '../types'

// この場所の、ポートが 2 個で、どこにもつながっていないケーブルの実物（はさむ・替えるときに選べるもの）
export function freeCables(graph: Graph): Item[] {
  const used = new Set<number>()
  for (const c of graph.connections) {
    used.add(c.a.item_id)
    used.add(c.b.item_id)
  }
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  return graph.items.filter((item) => {
    const d = definitions.get(item.definition_id)
    return d !== undefined && d.kind === 'cable' && d.ports.length === 2 && !used.has(item.id)
  })
}

// 自分の定義のうち、種類がケーブルで、ポートが 2 個のもの（はさむ・替えるときに、新しく置ける）
export function cableDefinitions(mine: Summary[]): Summary[] {
  return mine.filter((d) => d.kind === 'cable' && d.port_count === 2)
}
