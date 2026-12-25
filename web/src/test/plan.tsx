import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { getGraph, placeKeys } from '../places/api'
import { toPlan, type Plan } from '../places/plan/planModel'
import { usePlanActions, type PlanActions } from '../places/plan/usePlanActions'
import { usePlanSave } from '../places/plan/usePlanSave'
import type { Graph } from '../places/types'

// 配置図の部品（フォーム、一覧、パネル）のテストで使う、取得と操作の土台。
// graph は本物の問い合わせ（場所 1）で取り、操作は本物の usePlanActions（位置の保存と取り直しは、本物の usePlanSave）
type Args = { graph: Graph; plan: Plan; actions: PlanActions }

function Inner({ graph, roomId, children }: { graph: Graph; roomId: number; children: (args: Args) => ReactNode }) {
  const save = usePlanSave(1, roomId)
  const plan = toPlan(graph, roomId)
  const actions = usePlanActions(1, plan.room, save.refresh, save.rotate, save.checkRotation)
  return children({ graph, plan, actions })
}

// テスト専用のファイルなので、Fast Refresh の警告は当たらない
// oxlint-disable-next-line react/only-export-components
export function PlanHarness({ roomId, children }: { roomId: number; children: (args: Args) => ReactNode }) {
  const graph = useQuery({ queryKey: placeKeys.graph(1), queryFn: () => getGraph(1) })
  if (!graph.data) return <p>読み込み中…</p>
  if (!graph.data.rooms.some((r) => r.id === roomId)) return <p>部屋がありません</p>
  return (
    <Inner graph={graph.data} roomId={roomId}>
      {children}
    </Inner>
  )
}
