import { useMemo, useRef, type ReactNode } from 'react'
import { Link, Navigate, useOutletContext, useParams } from 'react-router'
import { idFromParam } from '../definitions/api'
import Editor from '../places/diagram/Editor'
import { narrow, toDiagram } from '../places/diagram/model'
import { useOnly } from '../places/families'
import { usePlacePaths } from '../places/placePaths'
import type { Graph, GraphDiagram } from '../places/types'
import FrameOnly from '../places/workspace/FrameOnly'
import { usePanel, type Panel } from '../places/workspace/usePanel'
import type { SelectionCarry } from '../places/workspace/useSelection'

// 読み取り専用では呼ばれない（図は位置を渡さず、変える操作も無い）。位置の保存・取り直しの確かめは、つながない
const noop = () => {}

// 図を出せないときの骨組み（帯の管理と、場所を選ぶボタンは出さない）
function SharedFrameOnly({ graph, panel, children }: { graph: Graph; panel: Panel; children: ReactNode }) {
  return (
    <FrameOnly graph={graph} current="diagram" panel={panel} notice={null} noticeLabel="結線図の知らせ" manage={false} places={false}>
      {children}
    </FrameOnly>
  )
}

// 1 枚の結線図（読み取り専用）。DiagramPage の DiagramView と同じく、graph から箱と線と印を作る
function SharedDiagram({ graph, diagram, panel, carry }: { graph: Graph; diagram: GraphDiagram; panel: Panel; carry: SelectionCarry }) {
  const only = useOnly()
  const whole = useMemo(() => {
    try {
      return toDiagram(graph, diagram.id)
    } catch {
      return null
    }
  }, [graph, diagram.id])
  const content = useMemo(() => (whole === null ? null : narrow(whole, only)), [whole, only])
  if (whole === null || content === null) {
    return (
      <SharedFrameOnly graph={graph} panel={panel}>
        <p role="alert" className="error">
          場所の内容を読めませんでした。読み込み直してください
        </p>
      </SharedFrameOnly>
    )
  }
  return (
    <Editor
      graph={graph}
      diagram={diagram}
      boxes={content.boxes}
      lines={content.lines}
      stubs={content.stubs}
      whole={whole}
      only={only}
      onMove={noop}
      refresh={noop}
      recheck={noop}
      panel={panel}
      carry={carry}
      manage={false}
      places={false}
    />
  )
}

// 公開リンクの結線図（/s/{合言葉} と /s/{合言葉}/diagrams/{id}）。
// 入口は、結線図があれば最初の図へ、無ければ配置図（最初の部屋）へ、どちらも無ければ「まだ何もありません」。
// 最後に開いた図は覚えない（公開の画面は、持ち主の端末の「最後に開いた図」を書き替えない）
export default function SharedDiagramPage() {
  const graph = useOutletContext<Graph>()
  const params = useParams()
  const paths = usePlacePaths()
  const panel = usePanel()
  // 選んでいる実物（図を切り替えても、選んだまま。DiagramPage と同じ形）
  const carried = useRef<number | null>(null)
  const carry = useMemo<SelectionCarry>(() => ({ get: () => carried.current, set: (itemId) => (carried.current = itemId) }), [])
  const placeId = graph.place.id

  if (params.diagramId === undefined) {
    if (graph.diagrams.length > 0) return <Navigate to={paths.diagram(placeId, graph.diagrams[0].id)} replace />
    if (graph.rooms.length > 0) return <Navigate to={paths.plan(placeId, graph.rooms[0].id)} replace />
    return (
      <SharedFrameOnly graph={graph} panel={panel}>
        <p className="empty">まだ何もありません</p>
      </SharedFrameOnly>
    )
  }
  const diagramId = idFromParam(params.diagramId)
  const diagram = graph.diagrams.find((d) => d.id === diagramId)
  if (!diagram) {
    return (
      <SharedFrameOnly graph={graph} panel={panel}>
        <section>
          <h2>結線図が見つかりません</h2>
          <p>
            <Link to={paths.diagram(placeId)}>結線図の入口へ</Link>
          </p>
        </section>
      </SharedFrameOnly>
    )
  }
  return <SharedDiagram key={diagram.id} graph={graph} diagram={diagram} panel={panel} carry={carry} />
}
