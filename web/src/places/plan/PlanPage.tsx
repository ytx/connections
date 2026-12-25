import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { codeOf } from '../../app/queryClient'
import { idFromParam } from '../../definitions/api'
import { getGraph, placeKeys } from '../api'
import { GraphLoadFailed, PlaceNotFound } from '../PlaceStatus'
import type { Graph } from '../types'
import type { Panel, PanelTab } from '../workspace/usePanel'
import { usePanel } from '../workspace/usePanel'
import Workspace from '../workspace/Workspace'
import { planPath } from './paths'
import PlanEditor from './PlanEditor'
import { toPlan } from './planModel'
import PlanManageTab from './PlanManageTab'

// 部屋の配置図が出せないとき（部屋が無い入口、無い部屋、内容が壊れている）の骨組み。図の枠に文を出し、
// 左のパネルは「管理」のタブだけ（部屋を作る）。開いたときに「管理」のタブを開く
function PlanFrameOnly({ graph, panel, notice, children }: { graph: Graph; panel: Panel; notice: ReactNode; children: ReactNode }) {
  const { reveal } = panel
  useEffect(() => {
    reveal('manage')
  }, [reveal])
  const tabs: PanelTab[] = [{ id: 'manage', label: '管理', content: <PlanManageTab placeId={graph.place.id} rooms={graph.rooms} /> }]
  return (
    <Workspace
      placeId={graph.place.id}
      placeName={graph.place.name}
      current="plan"
      rooms={graph.rooms}
      roomId={null}
      tabs={tabs}
      noticeLabel="配置図の知らせ"
      tab="manage"
      onTab={panel.setTab}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={notice}
    >
      <div className="workspace-empty">{children}</div>
    </Workspace>
  )
}

// 1 つの部屋の配置図。graph から部屋の分を作り、編集（PlanEditor）に渡す
function RoomPlan({ graph, roomId, panel, notice }: { graph: Graph; roomId: number; panel: Panel; notice: ReactNode }) {
  const plan = useMemo(() => {
    try {
      return toPlan(graph, roomId)
    } catch {
      return null
    }
  }, [graph, roomId])
  if (plan === null) {
    return (
      <PlanFrameOnly graph={graph} panel={panel} notice={notice}>
        <p role="alert" className="error">
          場所の内容を読めませんでした。読み込み直してください
        </p>
      </PlanFrameOnly>
    )
  }
  return <PlanEditor graph={graph} plan={plan} panel={panel} notice={notice} />
}

type Notice = { text: string; path: string }

// 移ってきた理由の文（部屋が別の画面で消されていて、配置図の入口へ移ったとき。usePlanActions が履歴の state で渡す）。
// 受け取ったら（ready：入口から最初の部屋へ移る途中でなければ）覚えて、履歴の state は消す（読み込み直しで、また出ないように）。
// 出すのは、受け取ったときのパスにいる間だけ（部屋を切り替えたら消え、戻っても出ない）
function useNotice(ready: boolean): { text: string | null; forward: unknown } {
  const location = useLocation()
  const navigate = useNavigate()
  const incoming = (location.state as { notice?: unknown } | null)?.notice
  const [notice, setNotice] = useState<Notice | null>(null)
  if (ready && typeof incoming === 'string' && (notice?.text !== incoming || notice.path !== location.pathname)) {
    setNotice({ text: incoming, path: location.pathname })
  } else if (notice && notice.path !== location.pathname) {
    setNotice(null)
  }
  useEffect(() => {
    if (ready && typeof incoming === 'string') void navigate(location.pathname + location.search, { replace: true, state: null })
  }, [ready, incoming, navigate, location.pathname, location.search])
  return { text: notice && notice.path === location.pathname ? notice.text : null, forward: location.state }
}

// 場所の配置図（/places/:id/plan と /places/:id/plan/:roomId）。図の画面の骨組み（Workspace）に載せる。
// 内容は、結線図と同じ graph の問い合わせから取る（結線図で変えたことが、そのまま見える）。
// :roomId が無ければ、最初の部屋へ移る。部屋が無ければ、図の枠に「部屋がありません」と出し、「管理」のタブを開く。
// 左のパネルの開閉とタブは、ここで持つ（部屋を切り替えても、開いているタブは変えない）。
// 読み込み中、見つからない、読めない、のときは、骨組みを使わない（アプリ全体の見出しが出たまま）。
// このページは、経路の側（routes.tsx）で、開いたときに読み込む
export default function PlanPage() {
  const params = useParams()
  const id = idFromParam(params.id)
  const graph = useQuery({ queryKey: placeKeys.graph(id ?? 0), queryFn: () => getGraph(id ?? 0), enabled: id !== null })
  const notice = useNotice(graph.data !== undefined && !(params.roomId === undefined && graph.data.rooms.length > 0))
  const panel = usePanel()

  if (id === null || (graph.isError && codeOf(graph.error) === 'NOT_FOUND')) return <PlaceNotFound />
  if (graph.isError && !graph.data) {
    if (codeOf(graph.error) === 'UNAUTHENTICATED') return null
    return <GraphLoadFailed code={codeOf(graph.error)} onRetry={() => void graph.refetch()} retrying={graph.isFetching} />
  }
  if (!graph.data) return <p>読み込み中…</p>

  const { rooms } = graph.data
  // 入口から最初の部屋へ移るときは、移ってきた理由の文（履歴の state）も渡す
  if (params.roomId === undefined && rooms.length > 0) return <Navigate to={planPath(id, rooms[0].id)} replace state={notice.forward} />

  const roomId = params.roomId === undefined ? null : idFromParam(params.roomId)
  const room = roomId === null ? undefined : rooms.find((r) => r.id === roomId)
  const noticeNode = notice.text && (
    <p role="alert" className="error">
      {notice.text}
    </p>
  )

  if (room) return <RoomPlan key={room.id} graph={graph.data} roomId={room.id} panel={panel} notice={noticeNode} />
  return (
    <PlanFrameOnly graph={graph.data} panel={panel} notice={noticeNode}>
      {params.roomId === undefined ? (
        <p className="empty">部屋がありません</p>
      ) : (
        <section>
          <h2>部屋が見つかりません</h2>
          <p>
            <Link to={planPath(id)}>配置図の入口へ</Link>
          </p>
        </section>
      )}
    </PlanFrameOnly>
  )
}
