import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useParams } from 'react-router'
import { codeOf } from '../../app/queryClient'
import { idFromParam } from '../../definitions/api'
import { getGraph, placeKeys } from '../api'
import { GraphLoadFailed, PlaceNotFound } from '../PlaceStatus'
import PlaceTabs from '../PlaceTabs'
import { planPath } from './paths'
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

// 場所の配置図（/places/:id/plan と /places/:id/plan/:roomId）。
// 内容は、結線図と同じ graph の問い合わせから取る（結線図で変えたことが、そのまま見える）。
// :roomId が無ければ、最初の部屋へ移る。部屋が無ければ、作るフォームだけ。
// このページは、経路の側（routes.tsx）で、開いたときに読み込む
export default function PlanPage() {
  const params = useParams()
  const id = idFromParam(params.id)
  const graph = useQuery({ queryKey: placeKeys.graph(id ?? 0), queryFn: () => getGraph(id ?? 0), enabled: id !== null })

  if (id === null || (graph.isError && codeOf(graph.error) === 'NOT_FOUND')) return <PlaceNotFound />
  if (graph.isError && !graph.data) {
    if (codeOf(graph.error) === 'UNAUTHENTICATED') return null
    return <GraphLoadFailed code={codeOf(graph.error)} onRetry={() => void graph.refetch()} retrying={graph.isFetching} />
  }
  if (!graph.data) return <p>読み込み中…</p>

  const { rooms } = graph.data
  if (params.roomId === undefined && rooms.length > 0) return <Navigate to={planPath(id, rooms[0].id)} replace />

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
        {/* 配置図（Task 7 で、図に替える） */}
        <div className="plan-placeholder">
          <p>（配置図）</p>
        </div>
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
      {body}
    </article>
  )
}
