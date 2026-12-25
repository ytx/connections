import { useQueryClient } from '@tanstack/react-query'
import { placeKeys, saveRoomLayout } from '../api'
import type { Graph, LayoutPosition, RoomLayout } from '../types'
import { useGraphSave } from '../useGraphSave'
import { carried, clampToRoom } from './planModel'

// 図で動かしたもの（cm の整数）。家具は左上の角、実物は中心。家具に乗っている実物は入れない（ここで足す）
export type PlanMove = { type: 'furniture' | 'item'; id: number; x_cm: number; y_cm: number }

// 動かしたものから、保存する位置を決める（graph はまだ動かす前の位置）。
// 家具は長方形の全体を、実物は中心を、部屋の中に収める。家具を動かしたら、その上に乗っていた実物を同じだけ動かす
// （「乗っている」は動かす前の位置で決める）。位置の変わらないものは入れない
export function layoutOf(graph: Graph, roomId: number, moves: PlanMove[]): RoomLayout {
  const room = graph.rooms.find((r) => r.id === roomId)
  if (!room) return { furniture: [], items: [] }
  const furniture = graph.furniture.filter((f) => f.room_id === roomId)
  const items = graph.items.filter((i) => i.room_id === roomId && i.plan_x_cm !== null && i.plan_y_cm !== null)

  const itemPositions = new Map<number, LayoutPosition>()
  for (const m of moves) {
    if (m.type !== 'item' || !items.some((i) => i.id === m.id)) continue
    itemPositions.set(m.id, { id: m.id, ...clampToRoom(m.x_cm, m.y_cm, room) })
  }
  const explicit = new Set(itemPositions.keys())

  const furniturePositions: LayoutPosition[] = []
  for (const m of moves) {
    if (m.type !== 'furniture') continue
    const f = furniture.find((x) => x.id === m.id)
    if (!f) continue
    const x_cm = Math.min(room.width_cm - f.width_cm, Math.max(0, m.x_cm))
    const y_cm = Math.min(room.depth_cm - f.depth_cm, Math.max(0, m.y_cm))
    const dx = x_cm - f.x_cm
    const dy = y_cm - f.y_cm
    if (dx === 0 && dy === 0) continue
    furniturePositions.push({ id: f.id, x_cm, y_cm })
    for (const i of carried(f, items, furniture)) {
      if (!explicit.has(i.id)) itemPositions.set(i.id, { id: i.id, x_cm: i.plan_x_cm! + dx, y_cm: i.plan_y_cm! + dy })
    }
  }

  const changed = [...itemPositions.values()].filter((p) => {
    const i = items.find((x) => x.id === p.id)!
    return i.plan_x_cm !== p.x_cm || i.plan_y_cm !== p.y_cm
  })
  return { furniture: furniturePositions, items: changed }
}

// graph の家具と実物の位置を書き換える（ほかは、そのまま）
function withLayout(graph: Graph, layout: RoomLayout): Graph {
  const f = new Map(layout.furniture.map((p) => [p.id, p]))
  const i = new Map(layout.items.map((p) => [p.id, p]))
  return {
    ...graph,
    furniture: graph.furniture.map((x) => {
      const p = f.get(x.id)
      return p ? { ...x, x_cm: p.x_cm, y_cm: p.y_cm } : x
    }),
    items: graph.items.map((x) => {
      const p = i.get(x.id)
      return p ? { ...x, plan_x_cm: p.x_cm, plan_y_cm: p.y_cm } : x
    }),
  }
}

// 配置図の位置の保存。動いた家具と実物だけを、1 回の PUT /rooms/{id}/layout で送る。
// 先に書き換える、失敗したら戻して取り直す、送り直さない、取り直しの時期は、結線図と同じ（useGraphSave）。
// ログインの切れ以外の失敗では、onFailed を呼ぶ（配置図の編集は、部屋が別の画面で消されていたかを確かめる。usePlanActions の recheck）。
// 矢印キーで続けて動かしたときのまとめ（500 ms）は、図（Plan）が行う
export function usePlanSave(placeId: number, roomId: number, onFailed?: () => void) {
  const client = useQueryClient()
  const { mutate, failed, refresh } = useGraphSave<RoomLayout>(placeId, {
    send: (layout) => saveRoomLayout(roomId, layout),
    apply: withLayout,
    previous: (before, layout) => ({
      furniture: (before?.furniture ?? [])
        .filter((f) => layout.furniture.some((p) => p.id === f.id))
        .map(({ id, x_cm, y_cm }) => ({ id, x_cm, y_cm })),
      items: (before?.items ?? [])
        .filter((i) => layout.items.some((p) => p.id === i.id))
        .map(({ id, plan_x_cm, plan_y_cm }) => ({ id, x_cm: plan_x_cm ?? 0, y_cm: plan_y_cm ?? 0 })),
    }),
    onFailed,
  })

  // 送ったら true。位置の変わるものが無ければ送らず、false（図は、箱を graph の位置に戻す）
  const onMove = (moves: PlanMove[]): boolean => {
    const graph = client.getQueryData<Graph>(placeKeys.graph(placeId))
    if (!graph) return false
    const layout = layoutOf(graph, roomId, moves)
    if (layout.furniture.length === 0 && layout.items.length === 0) return false
    mutate(layout)
    return true
  }
  return { onMove, failed, refresh }
}
