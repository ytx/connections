import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'
import { placeKeys, saveRoomLayout } from '../api'
import type { Graph, LayoutPosition, RoomLayout } from '../types'
import { useGraphSave } from '../useGraphSave'
import { carried, clampToRoom, rotateFurniture, rotationFits, type RotatedFurniture } from './planModel'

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

// graph の家具と実物の位置（と、付いていれば家具の大きさ、実物の向き）を書き換える（ほかは、そのまま）
function withLayout(graph: Graph, layout: RoomLayout): Graph {
  const f = new Map(layout.furniture.map((p) => [p.id, p]))
  const i = new Map(layout.items.map((p) => [p.id, p]))
  return {
    ...graph,
    furniture: graph.furniture.map((x) => {
      const p = f.get(x.id)
      if (!p) return x
      const size = p.width_cm === undefined || p.depth_cm === undefined ? {} : { width_cm: p.width_cm, depth_cm: p.depth_cm }
      return { ...x, x_cm: p.x_cm, y_cm: p.y_cm, ...size }
    }),
    items: graph.items.map((x) => {
      const p = i.get(x.id)
      if (!p) return x
      return { ...x, plan_x_cm: p.x_cm, plan_y_cm: p.y_cm, ...(p.rotation === undefined ? {} : { rotation: p.rotation }) }
    }),
  }
}

// 書き戻すための値（送る前の graph の、送る行と同じキー）
function previousOf(before: Graph | undefined, layout: RoomLayout): RoomLayout {
  return {
    furniture: (before?.furniture ?? []).flatMap((f) => {
      const p = layout.furniture.find((x) => x.id === f.id)
      if (!p) return []
      return [p.width_cm === undefined ? { id: f.id, x_cm: f.x_cm, y_cm: f.y_cm } : { id: f.id, x_cm: f.x_cm, y_cm: f.y_cm, width_cm: f.width_cm, depth_cm: f.depth_cm }]
    }),
    items: (before?.items ?? []).flatMap((i) => {
      const p = layout.items.find((x) => x.id === i.id)
      if (!p) return []
      const at = { id: i.id, x_cm: i.plan_x_cm ?? 0, y_cm: i.plan_y_cm ?? 0 }
      return [p.rotation === undefined ? at : { ...at, rotation: i.rotation }]
    }),
  }
}

// 送る値。送り先の部屋も入れる（順に送るので、送る時点の props で送り先が替わらないように）
type PlanSaveValue = { roomId: number; layout: RoomLayout }

// 家具を回した結果。sent：送って、保存された。outside：回すと部屋からはみ出すので、送っていない。
// missing：その家具が、いまの部屋に無い（送っていない）
export type RotateResult = 'sent' | 'outside' | 'missing'
// いまの内容で回したら、どうなるか。fits：部屋に収まる
export type RotationCheck = 'fits' | 'outside' | 'missing'

// 配置図の位置の保存。動いた家具と実物だけを、1 回の PUT /rooms/{id}/layout で送る。
// 先に書き換える、失敗したら戻して取り直す、送り直さない、取り直しの時期は、結線図と同じ（useGraphSave）。
// 保存は 1 つずつ順に送る（家具を回す保存が、その前後の位置の保存と、サーバで入れ違わないように）。
// ログインの切れ以外の失敗では、onFailed を呼ぶ（配置図の編集は、部屋が別の画面で消されていたかを確かめる。usePlanActions の recheck）。
// 矢印キーで続けて動かしたときのまとめ（500 ms）は、図（Plan）が行う。図は、まだ渡していない動きを渡す関数を flushRef に置く
export function usePlanSave(placeId: number, roomId: number, onFailed?: () => void) {
  const client = useQueryClient()
  // 送ると決めたが、まだ graph に書き込んでいない値（書き込みは、取り直しを止めた後になる）。
  // 動かした直後に回すとき、回す計算を、動かした後の位置から行うため
  const ahead = useRef<PlanSaveValue[]>([])
  // 最後に送った値（mutation の observer が追っている値）。回すのが失敗したとき、その後ろに位置の保存が並んでいれば、
  // observer はそちらを追っているので、失敗の印を消さない（消すと、後ろの保存の失敗も出なくなる）
  const lastSent = useRef<PlanSaveValue | null>(null)
  const flushRef = useRef<(() => void) | null>(null)
  const { mutateAsync, failed, refresh, dismiss } = useGraphSave<PlanSaveValue>(placeId, {
    send: (value) => saveRoomLayout(value.roomId, value.layout),
    apply: (graph, value) => withLayout(graph, value.layout),
    previous: (before, value) => {
      ahead.current = ahead.current.filter((v) => v !== value)
      return { roomId: value.roomId, layout: previousOf(before, value.layout) }
    },
    onFailed,
    scope: `plan-layout-${placeId}`,
  })

  // 送る値を書き込んだ後の graph（まだ書き込んでいない値も重ねる）
  const current = useCallback((): Graph | undefined => {
    const graph = client.getQueryData<Graph>(placeKeys.graph(placeId))
    return graph && ahead.current.reduce((g, v) => withLayout(g, v.layout), graph)
  }, [client, placeId])

  const send = useCallback(
    (layout: RoomLayout): Promise<void> => {
      const value = { roomId, layout }
      ahead.current = [...ahead.current, value]
      lastSent.current = value
      return mutateAsync(value)
    },
    [roomId, mutateAsync],
  )

  // 送ったら true。位置の変わるものが無ければ送らず、false（図は、箱を graph の位置に戻す）。
  // 失敗は、useGraphSave が扱う（位置を戻して、failed）
  const onMove = (moves: PlanMove[]): boolean => {
    const graph = current()
    if (!graph) return false
    const layout = layoutOf(graph, roomId, moves)
    if (layout.furniture.length === 0 && layout.items.length === 0) return false
    send(layout).catch(() => {})
    return true
  }

  // いまの graph（送る値を重ねたもの）で、家具を時計回りに 90 度回した結果。上の実物（carried）も一緒に回す。
  // 家具がいまの部屋に無ければ missing、回すと部屋からはみ出すなら outside
  const rotation = useCallback(
    (furnitureId: number): RotatedFurniture | 'outside' | 'missing' => {
      const graph = current()
      const room = graph?.rooms.find((r) => r.id === roomId)
      if (!graph || !room) return 'missing'
      const furniture = graph.furniture.filter((f) => f.room_id === roomId)
      const f = furniture.find((x) => x.id === furnitureId)
      if (!f) return 'missing'
      const items = graph.items.filter((i) => i.room_id === roomId && i.plan_x_cm !== null && i.plan_y_cm !== null)
      const rotated = rotateFurniture(f, carried(f, items, furniture))
      return rotationFits(rotated, room) ? rotated : 'outside'
    },
    [current, roomId],
  )

  // 家具を時計回りに 90 度回し、1 回の PUT で送る。
  // 図にまだ渡していない動き（矢印キー）があれば、先に送る（回す計算は、その後の位置から）。
  // 回すと部屋からはみ出すときは、送らない（サーバも 422 で断る）。
  // 送って失敗したときは、位置・大きさ・向きを元に戻して、誤りを投げる（位置の保存の失敗の印は出さない。文は呼ぶ側が出す）
  const rotate = useCallback(
    async (furnitureId: number): Promise<RotateResult> => {
      flushRef.current?.()
      const rotated = rotation(furnitureId)
      if (rotated === 'outside' || rotated === 'missing') return rotated
      const value = { furniture: [rotated.furniture], items: rotated.items }
      try {
        await send(value)
      } catch (e) {
        if (lastSent.current?.layout === value) dismiss()
        throw e
      }
      return 'sent'
    },
    [rotation, send, dismiss],
  )

  // 回した結果が、いまの graph で部屋に収まるか（回すのが 422 で断られ、取り直した後に、理由を見分けるのに使う）
  const checkRotation = useCallback(
    (furnitureId: number): RotationCheck => {
      const rotated = rotation(furnitureId)
      return rotated === 'outside' || rotated === 'missing' ? rotated : 'fits'
    },
    [rotation],
  )

  return { onMove, rotate, checkRotation, flushRef, failed, refresh }
}
