import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiFailure } from '../../api/client'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { placeKeys } from '../api'
import { CLOSED, NOT_FOUND_TEXT, ROOM_GONE_TEXT, SKIPPED, type Outcome } from '../outcome'
import type { FurnitureUpdate, Graph, Item, Room } from '../types'
import { createFurniture, deleteFurniture, placeItem, updateFurniture } from './editApi'
import { planPath } from './paths'
import type { PlanSelection } from './Plan'
import { furnitureSpot, roomCenter, turned } from './planModel'

export type PlanActions = {
  // 送っている最中（ボタンを aria-disabled にする）
  busy: boolean
  // ページの上に出す誤りの文（404）
  message: string | null
  // 足した家具・置いた実物（図が見せ終えたら clearPlaced で消す）
  placed: PlanSelection | null
  clearPlaced: () => void
  // 家具を足す。部屋の真ん中に置く
  addFurniture: (input: FurnitureUpdate) => Promise<Outcome>
  updateFurniture: (id: number, input: FurnitureUpdate) => Promise<Outcome>
  deleteFurniture: (id: number) => Promise<Outcome>
  // 実物をこの部屋の真ん中に置く（向き 0、高さなし）。ほかの部屋にあれば、この部屋へ移す
  placeItem: (itemId: number) => Promise<Outcome>
  // 置いてある実物を 90 度回す（位置と高さは、いまの値で送る。中心は動かない）
  rotateItem: (item: Item) => Promise<Outcome>
  // 床からの高さ（null は指定なし）。位置と向きは、いまの値で送る
  setItemHeight: (item: Item, height_cm: number | null) => Promise<Outcome>
  // 部屋から外す（実物は消えない）
  unplaceItem: (itemId: number) => Promise<Outcome>
  // 取り直して、部屋が無くなっていたら、理由の文を持って配置図の入口へ移る（部屋が別の画面で消されていたとき）。
  // 配置図の操作は、どれもこの 1 つの道を通る（ここの操作、位置の保存、部屋を変える・消す）
  recheck: () => void
}

// サーバの TOO_MANY は、この操作の中では家具の数（1 つの部屋に 100 個）だけ
export const TOO_MANY_FURNITURE_TEXT = '家具は 100 個までです'

// 配置図の編集の操作（結線図の useDiagramActions と同じ作り）。どれも useBusy で 1 つずつ送り、送り直さない。
// 成功したら refresh（graph の取り直し。位置の保存の途中なら、その後）を呼ぶ。
// 404 は、ページの上に文を出して取り直す。取り直した内容に、いまの部屋が無ければ、配置図の入口へ移る
// （部屋の誤りの 422（room_id の欄）も、部屋が消されたときに起きるので、同じく取り直して確かめる）
export function usePlanActions(placeId: number, room: Room, refresh: () => Promise<void>): PlanActions {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { busy, run } = useBusy()
  // useMutation を通す（ログインの切れを、ほかの保存と同じく MutationCache で扱うため）
  const mutation = useMutation({ mutationFn: (job: () => Promise<unknown>) => job() })
  const mutateAsync = mutation.mutateAsync
  const [message, setMessage] = useState<string | null>(null)
  const [placed, setPlaced] = useState<PlanSelection | null>(null)
  const clearPlaced = useCallback(() => setPlaced(null), [])
  const roomId = room.id

  // 取り直して、部屋が無くなっていたら、配置図の入口へ（残った部屋か、作るフォーム）。
  // 理由の文は、移った先（PlanPage）が出す（この部品は、移ると消えるため。履歴の state で渡す）
  const recheck = useCallback(() => {
    void refresh().then(() => {
      const g = client.getQueryData<Graph>(placeKeys.graph(placeId))
      if (g && !g.rooms.some((r) => r.id === roomId)) navigate(planPath(placeId), { replace: true, state: { notice: ROOM_GONE_TEXT } })
    })
  }, [refresh, client, placeId, roomId, navigate])

  const failed = useCallback(
    (e: unknown): Outcome => {
      const code = codeOf(e)
      if (code === 'UNAUTHENTICATED') return CLOSED
      if (code === 'NOT_FOUND') {
        setMessage(NOT_FOUND_TEXT)
        recheck()
        return CLOSED
      }
      const fields = e instanceof ApiFailure ? e.error.fields : {}
      if (Object.keys(fields).length > 0) {
        if ('room_id' in fields) recheck()
        return { ok: false, fields, top: null, closed: false }
      }
      return { ok: false, fields: {}, top: code === 'TOO_MANY' ? TOO_MANY_FURNITURE_TEXT : messageFor(code), closed: false }
    },
    [recheck],
  )

  const perform = useCallback(
    async <T>(job: () => Promise<T>, onOk?: (result: T) => void): Promise<Outcome> => {
      let outcome = SKIPPED
      await run(async () => {
        setMessage(null)
        try {
          const result = (await mutateAsync(job)) as T
          onOk?.(result)
          void refresh()
          outcome = { ok: true }
        } catch (e) {
          outcome = failed(e)
        }
      })
      return outcome
    },
    [run, mutateAsync, refresh, failed],
  )

  return useMemo((): PlanActions => {
    // 置いてある実物の、いまの位置・向き・高さに、変えるものを重ねて送る
    const replace = (item: Item, change: { rotation?: Item['rotation']; height_cm?: number | null }) =>
      perform(() =>
        placeItem(item.id, {
          room_id: roomId,
          x_cm: item.plan_x_cm ?? roomCenter(room).x_cm,
          y_cm: item.plan_y_cm ?? roomCenter(room).y_cm,
          rotation: change.rotation ?? item.rotation,
          height_cm: change.height_cm === undefined ? item.height_cm : change.height_cm,
        }),
      )
    return {
      busy,
      message,
      placed,
      clearPlaced,
      addFurniture: (input) =>
        perform(
          () => createFurniture(roomId, { ...input, ...furnitureSpot(room, input.width_cm, input.depth_cm) }),
          (f) => setPlaced({ type: 'furniture', id: f.id }),
        ),
      updateFurniture: (id, input) => perform(() => updateFurniture(id, input)),
      deleteFurniture: (id) => perform(() => deleteFurniture(id)),
      placeItem: (itemId) =>
        perform(
          () => placeItem(itemId, { room_id: roomId, ...roomCenter(room), rotation: 0, height_cm: null }),
          (item) => setPlaced({ type: 'item', id: item.id }),
        ),
      rotateItem: (item) => replace(item, { rotation: turned(item.rotation) }),
      setItemHeight: (item, height_cm) => replace(item, { height_cm }),
      unplaceItem: (itemId) => perform(() => placeItem(itemId, { room_id: null })),
      recheck,
    }
  }, [busy, message, placed, clearPlaced, perform, roomId, room, recheck])
}
