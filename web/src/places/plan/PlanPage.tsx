import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { codeOf } from '../../app/queryClient'
import { idFromParam } from '../../definitions/api'
import { getGraph, placeKeys } from '../api'
import { GraphLoadFailed, PlaceNotFound } from '../PlaceStatus'
import type { Graph } from '../types'
import PlaceTabs from '../PlaceTabs'
import { planPath } from './paths'
import PlanEditor from './PlanEditor'
import { toPlan } from './planModel'
import RoomList, { CreateRoomForm } from './RoomList'

function RoomNotFound({ placeId }: { placeId: number }) {
  return (
    <section>
      <h2>部屋が見つかりません</h2>
      <p>
        <Link to={planPath(placeId)}>配置図の入口へ</Link>
      </p>
    </section>
  )
}

// 1 つの部屋の配置図。graph から部屋の分を作り、編集（PlanEditor）に渡す
function RoomPlan({ graph, roomId }: { graph: Graph; roomId: number }) {
  const plan = useMemo(() => {
    try {
      return toPlan(graph, roomId)
    } catch {
      return null
    }
  }, [graph, roomId])
  if (plan === null) return <p role="alert" className="error">場所の内容を読めませんでした。読み込み直してください</p>
  return <PlanEditor graph={graph} plan={plan} />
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

// 場所の配置図（/places/:id/plan と /places/:id/plan/:roomId）。
// 内容は、結線図と同じ graph の問い合わせから取る（結線図で変えたことが、そのまま見える）。
// :roomId が無ければ、最初の部屋へ移る。部屋が無ければ、作るフォームだけ。
// このページは、経路の側（routes.tsx）で、開いたときに読み込む
export default function PlanPage() {
  const params = useParams()
  const id = idFromParam(params.id)
  const graph = useQuery({ queryKey: placeKeys.graph(id ?? 0), queryFn: () => getGraph(id ?? 0), enabled: id !== null })
  const notice = useNotice(graph.data !== undefined && !(params.roomId === undefined && graph.data.rooms.length > 0))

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

  let body
  if (params.roomId === undefined) {
    body = (
      <div className="empty">
        <p>部屋を作ると、機器の置き場所と、ケーブルの長さが足りるかを確かめられます</p>
        <CreateRoomForm placeId={id} />
      </div>
    )
  } else if (!room) {
    body = <RoomNotFound placeId={id} />
  } else {
    body = (
      <>
        <RoomList key={room.id} placeId={id} rooms={rooms} current={room} />
        <RoomPlan key={`plan-${room.id}`} graph={graph.data} roomId={room.id} />
      </>
    )
  }

  return (
    <article className="plan-page">
      <div className="page-head">
        <h1>{graph.data.place.name}</h1>
        <Link to="/places">場所の一覧へ</Link>
      </div>
      <PlaceTabs placeId={id} current="plan" />
      {notice.text && (
        <p role="alert" className="error">
          {notice.text}
        </p>
      )}
      {body}
    </article>
  )
}
