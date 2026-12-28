import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import { useCachedAt } from '../api/offline'
import { FROM_LANDING, useDropLandingMark, useRememberLast } from '../app/lastOpened'
import { codeOf } from '../app/queryClient'
import { carryModal } from '../app/useModal'
import { idFromParam } from '../definitions/api'
import { getGraph, placeKeys } from './api'
import Editor from './diagram/Editor'
import { narrow, toDiagram, type Move } from './diagram/model'
import { useOnly } from './families'
import { DIAGRAM_GONE_TEXT } from './outcome'
import { GraphLoadFailed, PlaceNotFound } from './PlaceStatus'
import { usePlacePaths } from './placePaths'
import { ReadOnlyContext, useReadOnly } from './readOnly'
import type { Graph, GraphDiagram } from './types'
import { useLayoutSave } from './useLayoutSave'
import FrameOnly, { EmptyFrame } from './workspace/FrameOnly'
import type { Panel } from './workspace/usePanel'
import type { SelectionCarry } from './workspace/useSelection'
import { usePanel } from './workspace/usePanel'
import { useNotice } from './workspace/useNotice'
import { useRecheck } from './workspace/useRecheck'
import { useRefetchWhenOnline } from './useRefetchWhenOnline'

// 内容が壊れているとき（ありえない）。図の画面の骨組みを使わない（枠の帯の道具は出ない。ロゴとメニューは出る）
function Broken({ graph, onRetry, retrying }: { graph: Graph; onRetry: () => void; retrying: boolean }) {
  const paths = usePlacePaths()
  return (
    <article className="diagram-page">
      <div className="page-head">
        <h1>{graph.place.name}</h1>
        <Link to="/places">場所の一覧へ</Link>
        <Link to={paths.plan(graph.place.id)}>配置図へ</Link>
      </div>
      <div role="alert" className="error">
        <p>場所の内容を読めませんでした。読み込み直してください</p>
        <button type="button" onClick={onRetry} disabled={retrying}>
          やり直す
        </button>
      </div>
    </article>
  )
}

type DiagramViewProps = {
  graph: Graph
  diagram: GraphDiagram
  panel: Panel
  onMove: (diagramId: number, moves: Move[]) => void
  refresh: () => Promise<void>
  recheck: () => void
  notice: ReactNode
  onRetry: () => void
  retrying: boolean
  carry: SelectionCarry
  // 帯の「結線図を管理…」を出すか（通信がないときは出さない）
  manage: boolean
}

// 1 枚の結線図。graph から、その図の箱と線と印を作り（種類で絞っていれば narrow）、編集（Editor）に渡す。
// 図ごとに作り直す（ページが key で分ける）。絞り方を変えても作り直さない（箱の位置と、図の収まり方を変えない）
function DiagramView({ graph, diagram, panel, onMove, refresh, recheck, notice, onRetry, retrying, carry, manage }: DiagramViewProps) {
  const only = useOnly()
  const whole = useMemo(() => {
    try {
      return toDiagram(graph, diagram.id)
    } catch {
      return null
    }
  }, [graph, diagram.id])
  const content = useMemo(() => (whole === null ? null : narrow(whole, only)), [whole, only])
  // 動かした位置は、この図へ送る（図を切り替えた後に、前の図に残っていた位置が渡されても、前の図へ送る）
  const diagramId = diagram.id
  const move = useCallback((moves: Move[]) => onMove(diagramId, moves), [onMove, diagramId])
  if (content === null) return <Broken graph={graph} onRetry={onRetry} retrying={retrying} />
  return (
    <Editor
      graph={graph}
      diagram={diagram}
      boxes={content.boxes}
      lines={content.lines}
      stubs={content.stubs}
      whole={whole ?? content}
      only={only}
      onMove={move}
      refresh={refresh}
      recheck={recheck}
      panel={panel}
      notice={notice}
      carry={carry}
      manage={manage}
    />
  )
}

// 読み取り専用の間に、図へ渡す（位置の保存も、取り直しの確かめもしない）
const noMove = () => {}
const noRefresh = () => Promise.resolve()
const noRecheck = () => {}

// 場所の結線図（/places/:id と /places/:id/diagrams/:diagramId）。図の画面の骨組み（Workspace）に載せる。
// :diagramId が無ければ、最初の図（id の小さい順）へ移る。図が無ければ、図の枠に「まだありません」と、管理のモーダルを開く「結線図を作る」。
// 箱を動かすと、その図の上の位置を保存する。置く、つなぐ、外す、消す、載せるは Editor。
// 左のパネルの開閉とタブは、ここで持つ（図を切り替えても、開いているタブは変えない）。
// 図が別の画面で消されていたときは、どの操作でも、入口へ移って理由の文を出す（useRecheck。配置図の部屋と同じ道）。
// 読み込み中、見つからない、読めない、のときは、骨組みを使わない（枠の帯の道具は出ない。ロゴとメニューは出る）。
// 通信がない（端末の控えを使っている）間は、読み取り専用の形で出す（位置の保存、取り直しの確かめ、結線図の管理をしない）。
// 控えにも無い場所は「通信がないため、表示できません」。
// このページは、図（React Flow）と一緒に、経路の側（routes.tsx）で後から読み込む
export default function DiagramPage() {
  // 通信がない（端末の控えを使っている）。外側で読み取り専用と決まっていれば、それも引き継ぐ
  const offline = useCachedAt() !== null
  const outer = useReadOnly()
  const readOnly = offline || outer
  const params = useParams()
  const id = idFromParam(params.id)
  const graph = useQuery({ queryKey: placeKeys.graph(id ?? 0), queryFn: () => getGraph(id ?? 0), enabled: id !== null })
  // 通信がない間に、ブラウザが通信の戻りを知らせたら、取り直す（控えにも無くて出せなかったときも）
  useRefetchWhenOnline(offline || graph.isError, graph.refetch)
  const notice = useNotice(graph.data !== undefined && !(params.diagramId === undefined && graph.data.diagrams.length > 0))
  const panel = usePanel()
  const diagramId = params.diagramId === undefined ? null : idFromParam(params.diagramId)
  const paths = usePlacePaths()
  const location = useLocation()
  // 選んでいる実物（図を切り替えても、選んだまま。図ごとに Editor を作り直すので、ここで持つ）
  const carried = useRef<number | null>(null)
  const carry = useMemo<SelectionCarry>(() => ({ get: () => carried.current, set: (itemId) => (carried.current = itemId) }), [])

  // 開けた（場所が読めた）ら、最後に開いていた図として覚える（入口から最初の図へ移る途中は、移った先で覚える）
  const opened = id !== null && graph.data !== undefined && !(graph.isError && codeOf(graph.error) === 'NOT_FOUND')
  const forwarding = params.diagramId === undefined && (graph.data?.diagrams.length ?? 0) > 0
  const shownId = graph.data?.diagrams.find((d) => d.id === diagramId)?.id ?? null
  useRememberLast(opened && !forwarding ? { place: id, view: 'diagram', id: shownId } : null)
  // 送られた図・部屋が開けたら、Landing の印を外す
  useDropLandingMark(opened && shownId !== null)

  // 位置の保存の失敗も、図が消されていないかを確かめる（recheck は、保存の取り直しを待つ refresh を使うので、後で作る）
  const recheckRef = useRef(() => {})
  const onSaveFailed = useCallback(() => recheckRef.current(), [])
  const layout = useLayoutSave(id ?? 0, onSaveFailed)
  const recheck = useRecheck(
    id ?? 0,
    layout.refresh,
    (g) => g.diagrams.some((d) => d.id === diagramId),
    paths.diagram(id ?? 0),
    DIAGRAM_GONE_TEXT,
  )
  useEffect(() => {
    recheckRef.current = recheck
  }, [recheck])
  // 図を切り替えたら、位置の保存の失敗の文を消す（前の図の失敗を、戻ってきたときに出し直さない。
  // 切り替えの後に届いた前の図の失敗も、新しい図では出さず、戻ったときにも出さない）
  const { dismissFailure } = layout
  useEffect(() => {
    dismissFailure()
  }, [diagramId, dismissFailure])

  if (id === null || (graph.isError && codeOf(graph.error) === 'NOT_FOUND')) return <PlaceNotFound placeId={id} />
  if (graph.isError && !graph.data) {
    if (codeOf(graph.error) === 'UNAUTHENTICATED') return null
    return <GraphLoadFailed code={codeOf(graph.error)} onRetry={() => void graph.refetch()} retrying={graph.isFetching} offline />
  }
  if (!graph.data) return <p>読み込み中…</p>

  const { diagrams } = graph.data
  // 入口から最初の図へ移るときは、移ってきた理由の文（履歴の state）も渡す
  // 開いていたモーダル（?m=）は、移った先にも付ける（管理のモーダルは除く。carryModal の leaveManage）
  if (params.diagramId === undefined && diagrams.length > 0) {
    return <Navigate to={carryModal(paths.diagram(id, diagrams[0].id), location.search, { leaveManage: true })} replace state={notice.forward} />
  }

  const diagram = diagramId === null ? undefined : diagrams.find((d) => d.id === diagramId)
  // 最後に開いていた図へ送られて（Landing）、その図が消えていたときは、入口へ移る（直接開いた URL では「見つかりません」）
  if (params.diagramId !== undefined && !diagram && (location.state as Record<string, unknown> | null)?.[FROM_LANDING] === true) {
    return <Navigate to={carryModal(paths.diagram(id), location.search)} replace />
  }
  const noticeNode = (
    <>
      {notice.text && (
        <p role="alert" className="error">
          {notice.text}
        </p>
      )}
      {layout.failedOn !== null && layout.failedOn === diagramId && (
        <p role="alert" className="error">
          位置を保存できませんでした
        </p>
      )}
    </>
  )

  if (diagram) {
    return (
      <ReadOnlyContext value={readOnly}>
        <DiagramView
          key={diagram.id}
          graph={graph.data}
          diagram={diagram}
          panel={panel}
          onMove={readOnly ? noMove : layout.onMove}
          refresh={readOnly ? noRefresh : layout.refresh}
          recheck={readOnly ? noRecheck : recheck}
          notice={noticeNode}
          onRetry={() => void graph.refetch()}
          retrying={graph.isFetching}
          carry={carry}
          manage={!readOnly}
        />
      </ReadOnlyContext>
    )
  }
  return (
    <ReadOnlyContext value={readOnly}>
      <FrameOnly
        graph={graph.data}
        current="diagram"
        panel={panel}
        notice={noticeNode}
        noticeLabel="結線図の知らせ"
        manage={!readOnly}
      >
        {params.diagramId === undefined ? (
          <EmptyFrame createLabel="結線図を作る" readOnlyText="結線図は、まだありません" />
        ) : (
          <section>
            <h2>結線図が見つかりません</h2>
            <p>
              <Link to={paths.diagram(id)}>結線図の入口へ</Link>
            </p>
          </section>
        )}
      </FrameOnly>
    </ReadOnlyContext>
  )
}
