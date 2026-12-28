import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import { useCachedAt } from '../../api/offline'
import { FROM_LANDING, useDropLandingMark, useRememberLast } from '../../app/lastOpened'
import { codeOf } from '../../app/queryClient'
import { carryModal } from '../../app/useModal'
import { idFromParam } from '../../definitions/api'
import { getGraph, placeKeys } from '../api'
import { GraphLoadFailed, PlaceNotFound } from '../PlaceStatus'
import type { Graph } from '../types'
import FrameOnly, { EmptyFrame } from '../workspace/FrameOnly'
import type { Panel } from '../workspace/usePanel'
import { usePanel } from '../workspace/usePanel'
import { useNotice } from '../workspace/useNotice'
import type { SelectionCarry } from '../workspace/useSelection'
import { useOnly } from '../families'
import { usePlacePaths } from '../placePaths'
import { ReadOnlyContext, useReadOnly } from '../readOnly'
import PlanEditor from './PlanEditor'
import { toPlan } from './planModel'
import { useRefetchWhenOnline } from '../useRefetchWhenOnline'

// 部屋の配置図が出せないとき（部屋が無い入口、無い部屋、内容が壊れている）の骨組み（結線図と共通の FrameOnly。左のパネルは無い）
function PlanFrameOnly({ graph, panel, notice, children, manage }: { graph: Graph; panel: Panel; notice: ReactNode; children: ReactNode; manage: boolean }) {
  return (
    <FrameOnly
      graph={graph}
      current="plan"
      panel={panel}
      notice={notice}
      noticeLabel="配置図の知らせ"
      manage={manage}
    >
      {children}
    </FrameOnly>
  )
}

// 1 つの部屋の配置図。graph から部屋の分を作り（種類で絞っていれば、その仲間の線だけ）、編集（PlanEditor）に渡す
type RoomPlanProps = { graph: Graph; roomId: number; panel: Panel; notice: ReactNode; carry: SelectionCarry; manage: boolean }
function RoomPlan({ graph, roomId, panel, notice, carry, manage }: RoomPlanProps) {
  const only = useOnly()
  const plan = useMemo(() => {
    try {
      return toPlan(graph, roomId, only)
    } catch {
      return null
    }
  }, [graph, roomId, only])
  if (plan === null) {
    return (
      <PlanFrameOnly graph={graph} panel={panel} notice={notice} manage={manage}>
        <p role="alert" className="error">
          場所の内容を読めませんでした。読み込み直してください
        </p>
      </PlanFrameOnly>
    )
  }
  return <PlanEditor graph={graph} plan={plan} panel={panel} notice={notice} carry={carry} manage={manage} />
}

// 場所の配置図（/places/:id/plan と /places/:id/plan/:roomId）。図の画面の骨組み（Workspace）に載せる。
// 内容は、結線図と同じ graph の問い合わせから取る（結線図で変えたことが、そのまま見える）。
// :roomId が無ければ、最初の部屋へ移る。部屋が無ければ、図の枠に「まだありません」と、管理のモーダルを開く「部屋を作る」。
// 左のパネルの開閉とタブは、ここで持つ（部屋を切り替えても、開いているタブは変えない）。
// 読み込み中、見つからない、読めない、のときは、骨組みを使わない（枠の帯の道具は出ない。ロゴとメニューは出る）。
// 通信がない（端末の控えを使っている）間は、読み取り専用の形で出す（部屋の管理も出さない）。控えにも無い場所は「通信がないため、表示できません」。
// このページは、経路の側（routes.tsx）で、開いたときに読み込む
export default function PlanPage() {
  // 通信がない（端末の控えを使っている）。外側で読み取り専用と決まっていれば、それも引き継ぐ
  const offline = useCachedAt() !== null
  const outer = useReadOnly()
  const readOnly = offline || outer
  const params = useParams()
  const id = idFromParam(params.id)
  const graph = useQuery({ queryKey: placeKeys.graph(id ?? 0), queryFn: () => getGraph(id ?? 0), enabled: id !== null })
  // 通信がない間に、ブラウザが通信の戻りを知らせたら、取り直す（控えにも無くて出せなかったときも）
  useRefetchWhenOnline(offline || graph.isError, graph.refetch)
  const notice = useNotice(graph.data !== undefined && !(params.roomId === undefined && graph.data.rooms.length > 0))
  const panel = usePanel()
  const paths = usePlacePaths()
  const location = useLocation()
  const roomId = params.roomId === undefined ? null : idFromParam(params.roomId)
  // 選んでいる実物（部屋を切り替えても、選んだまま。部屋ごとに PlanEditor を作り直すので、ここで持つ。結線図の DiagramPage と同じ）
  const carried = useRef<number | null>(null)
  const carry = useMemo<SelectionCarry>(() => ({ get: () => carried.current, set: (itemId) => (carried.current = itemId) }), [])

  // 開けた（場所が読めた）ら、最後に開いていた図として覚える（入口から最初の部屋へ移る途中は、移った先で覚える）
  const opened = id !== null && graph.data !== undefined && !(graph.isError && codeOf(graph.error) === 'NOT_FOUND')
  const forwarding = params.roomId === undefined && (graph.data?.rooms.length ?? 0) > 0
  const shownId = graph.data?.rooms.find((r) => r.id === roomId)?.id ?? null
  useRememberLast(opened && !forwarding ? { place: id, view: 'plan', id: shownId } : null)
  // 送られた図・部屋が開けたら、Landing の印を外す
  useDropLandingMark(opened && shownId !== null)

  if (id === null || (graph.isError && codeOf(graph.error) === 'NOT_FOUND')) return <PlaceNotFound placeId={id} />
  if (graph.isError && !graph.data) {
    if (codeOf(graph.error) === 'UNAUTHENTICATED') return null
    return <GraphLoadFailed code={codeOf(graph.error)} onRetry={() => void graph.refetch()} retrying={graph.isFetching} offline />
  }
  if (!graph.data) return <p>読み込み中…</p>

  const { rooms } = graph.data
  // 入口から最初の部屋へ移るときは、移ってきた理由の文（履歴の state）も渡す
  // 開いていたモーダル（?m=）は、移った先にも付ける（管理のモーダルは除く。carryModal の leaveManage）
  if (params.roomId === undefined && rooms.length > 0) {
    return <Navigate to={carryModal(paths.plan(id, rooms[0].id), location.search, { leaveManage: true })} replace state={notice.forward} />
  }

  const room = roomId === null ? undefined : rooms.find((r) => r.id === roomId)
  // 最後に開いていた部屋へ送られて（Landing）、その部屋が消えていたときは、入口へ移る（直接開いた URL では「見つかりません」）
  if (params.roomId !== undefined && !room && (location.state as Record<string, unknown> | null)?.[FROM_LANDING] === true) {
    return <Navigate to={carryModal(paths.plan(id), location.search)} replace />
  }
  const noticeNode = notice.text && (
    <p role="alert" className="error">
      {notice.text}
    </p>
  )

  return (
    <ReadOnlyContext value={readOnly}>
      {room ? (
        <RoomPlan key={room.id} graph={graph.data} roomId={room.id} panel={panel} notice={noticeNode} carry={carry} manage={!readOnly} />
      ) : (
        <PlanFrameOnly graph={graph.data} panel={panel} notice={noticeNode} manage={!readOnly}>
          {params.roomId === undefined ? (
            <EmptyFrame createLabel="部屋を作る" readOnlyText="部屋は、まだありません" />
          ) : (
            <section>
              <h2>部屋が見つかりません</h2>
              <p>
                <Link to={paths.plan(id)}>配置図の入口へ</Link>
              </p>
            </section>
          )}
        </PlanFrameOnly>
      )}
    </ReadOnlyContext>
  )
}
