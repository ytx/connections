// つないだ後に出す知らせ（警告）の文を作る、純粋な関数
import { shapeLabel } from '../../definitions/portShapes'
import type { ConnectResult, End, Graph, GraphPort } from '../types'
import { clashes } from './model'

export const GENDER_NOTICE = 'オスとメスの組み合わせが合っていません。つないだままにできます'
export const DIRECTION_NOTICE = '出力と出力（または、入力と入力）がつながっています。つないだままにできます'
const shapeNotice = (a: GraphPort | undefined, b: GraphPort | undefined) =>
  a && b ? `形が合っていません（${shapeLabel(a.shape)} と ${shapeLabel(b.shape)}）。つないだままにできます` : '形が合っていません。つないだままにできます'

// 端のポート。graph と、応答で新しく来た定義（定義から作ったケーブル）から探す
function portFinder(graph: Graph, result: ConnectResult): (e: End) => GraphPort | undefined {
  const items = new Map(graph.items.map((i) => [i.id, i]))
  if (result.item) items.set(result.item.id, result.item)
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  if (result.definition) definitions.set(result.definition.id, result.definition)
  return (e) => {
    const item = items.get(e.item_id)
    return item && definitions.get(item.definition_id)?.ports.find((p) => p.id === e.port_id)
  }
}

// 形・オス・メスはサーバの判定（応答の結線の warning。ケーブルをはさんだときは 2 つのどちらか）。
// 向きは画面の判定（線の両端 ends のポートの向き。model.ts と同じ決まり）
export function connectNotices(result: ConnectResult, ends: { a: End; b: End }, graph: Graph): string[] {
  const port = portFinder(graph, result)
  const notices: string[] = []
  const warned = result.connections.find((c) => c.warning !== null)
  if (warned?.warning === 'shape') notices.push(shapeNotice(port(warned.a), port(warned.b)))
  if (warned?.warning === 'gender') notices.push(GENDER_NOTICE)
  const a = port(ends.a)
  const b = port(ends.b)
  if (a && b && clashes(a.direction, b.direction)) notices.push(DIRECTION_NOTICE)
  return notices
}
