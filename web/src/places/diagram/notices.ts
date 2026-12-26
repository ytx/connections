// つないだ後に出す知らせの文を作る、純粋な関数。
// 知らせには種類がある：うまくいったこと（info。ふつうの文字と枠）と、警告（warning。赤の文字と枠）
import { titleOf } from '../../definitions/format'
import { shapeLabel } from '../../definitions/portShapes'
import type { ConnectResult, End, Graph, GraphPort } from '../types'
import { directionClash } from './model'

export const GENDER_NOTICE = 'オスとメスの組み合わせが合っていません。つないだままにできます'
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
  const clash = a && b ? directionClash(a.direction, a.shape, b.direction, b.shape) : null
  if (clash !== null) notices.push(`${clash}どうしがつながっています。つないだままにできます`)
  return notices
}

export type NoticeKind = 'info' | 'warning'
export type Notice = { text: string; kind: NoticeKind }
export const info = (text: string): Notice => ({ text, kind: 'info' })
export const warning = (text: string): Notice => ({ text, kind: 'warning' })

// ケーブルが入ったとき（線を引いて、サーバが合う汎用のケーブルをはさんだ。直接の線に、定義からケーブルをはさんだ）
export const cableInsertedText = (title: string) => `${title} をはさんでつなぎました`

// 線を引いてつないだ後、直接の線にケーブルをはさんだ後の知らせ。ケーブルの実物を作ったとき（応答に item と definition がある）は、
// そのことを先に（info）。続けて、警告の文（connectNotices。warning）
export function joinedNotices(result: ConnectResult, ends: { a: End; b: End }, graph: Graph): Notice[] {
  const inserted = result.item && result.definition ? [info(cableInsertedText(titleOf(result.definition)))] : []
  return [...inserted, ...connectNotices(result, ends, graph).map(warning)]
}
