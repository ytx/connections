import { useMemo, useRef, type ReactNode } from 'react'
import { Link, Navigate, useOutletContext, useParams } from 'react-router'
import { idFromParam } from '../definitions/api'
import { useOnly } from '../places/families'
import { usePlacePaths } from '../places/placePaths'
import PlanEditor from '../places/plan/PlanEditor'
import { toPlan } from '../places/plan/planModel'
import type { Graph } from '../places/types'
import FrameOnly, { EmptyFrame } from '../places/workspace/FrameOnly'
import { usePanel, type Panel } from '../places/workspace/usePanel'
import type { SelectionCarry } from '../places/workspace/useSelection'

// 配置図を出せないときの骨組み（帯の管理と、場所を選ぶボタンは出さない）
function SharedPlanFrameOnly({ graph, panel, children }: { graph: Graph; panel: Panel; children: ReactNode }) {
  return (
    <FrameOnly graph={graph} current="plan" panel={panel} notice={null} noticeLabel="配置図の知らせ" manage={false} places={false}>
      {children}
    </FrameOnly>
  )
}

// 1 つの部屋の配置図（読み取り専用）。PlanPage の RoomPlan と同じく、graph から部屋の分を作る
function SharedRoom({ graph, roomId, panel, carry }: { graph: Graph; roomId: number; panel: Panel; carry: SelectionCarry }) {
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
      <SharedPlanFrameOnly graph={graph} panel={panel}>
        <p role="alert" className="error">
          場所の内容を読めませんでした。読み込み直してください
        </p>
      </SharedPlanFrameOnly>
    )
  }
  return <PlanEditor graph={graph} plan={plan} panel={panel} carry={carry} manage={false} places={false} />
}

// 公開リンクの配置図（/s/{合言葉}/plan と /s/{合言葉}/plan/{部屋}）。入口は、最初の部屋へ移る。部屋が無ければ「部屋は、まだありません」
export default function SharedPlanPage() {
  const graph = useOutletContext<Graph>()
  const params = useParams()
  const paths = usePlacePaths()
  const panel = usePanel()
  // 選んでいる実物（部屋を切り替えても、選んだまま。PlanPage と同じ形）
  const carried = useRef<number | null>(null)
  const carry = useMemo<SelectionCarry>(() => ({ get: () => carried.current, set: (itemId) => (carried.current = itemId) }), [])
  const placeId = graph.place.id

  if (params.roomId === undefined) {
    if (graph.rooms.length > 0) return <Navigate to={paths.plan(placeId, graph.rooms[0].id)} replace />
    return (
      <SharedPlanFrameOnly graph={graph} panel={panel}>
        <EmptyFrame createLabel="部屋を作る" readOnlyText="部屋は、まだありません" />
      </SharedPlanFrameOnly>
    )
  }
  const roomId = idFromParam(params.roomId)
  const room = graph.rooms.find((r) => r.id === roomId)
  if (!room) {
    return (
      <SharedPlanFrameOnly graph={graph} panel={panel}>
        <section>
          <h2>部屋が見つかりません</h2>
          <p>
            <Link to={paths.plan(placeId)}>配置図の入口へ</Link>
          </p>
        </section>
      </SharedPlanFrameOnly>
    )
  }
  return <SharedRoom key={room.id} graph={graph} roomId={room.id} panel={panel} carry={carry} />
}
