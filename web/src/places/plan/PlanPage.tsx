import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { codeOf } from '../../app/queryClient'
import { idFromParam } from '../../definitions/api'
import { getGraph, placeKeys } from '../api'
import { GraphLoadFailed, PlaceNotFound } from '../PlaceStatus'
import type { Graph } from '../types'
import PlaceTabs from '../PlaceTabs'
import { planPath } from './paths'
import Plan from './Plan'
import PlanList from './PlanList'
import { toPlan } from './planModel'
import RoomList, { CreateRoomForm } from './RoomList'
import { usePlanSave } from './usePlanSave'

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

// 1 つの部屋の配置図と、その下の文字の一覧。動かした位置を保存する（失敗したら取り直して、誤りを出す）
function RoomPlan({ placeId, graph, roomId }: { placeId: number; graph: Graph; roomId: number }) {
  const save = usePlanSave(placeId, roomId)
  const plan = useMemo(() => {
    try {
      return toPlan(graph, roomId)
    } catch {
      return null
    }
  }, [graph, roomId])
  if (plan === null) return <p role="alert" className="error">場所の内容を読めませんでした。読み込み直してください</p>
  return (
    <>
      {save.failed && (
        <p role="alert" className="error">
          位置を保存できませんでした
        </p>
      )}
      <Plan plan={plan} onMove={save.onMove} />
      <PlanList plan={plan} />
    </>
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
        <RoomPlan key={`plan-${room.id}`} placeId={id} graph={graph.data} roomId={room.id} />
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
