import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { ApiFailure } from '../../api/client'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { definitionKeys } from '../../definitions/api'
import { CLOSED, NOT_FOUND_TEXT, ROOM_GONE_TEXT, SKIPPED, TOO_MANY_ITEMS_TEXT, type Outcome } from '../outcome'
import { updateItem } from '../api'
import type { DefinitionPick, FurnitureUpdate, Graph, Item, ItemUpdate, Room } from '../types'
import { useRecheck } from '../workspace/useRecheck'
import { placeKeys } from '../keys'
import { createFurniture, createPlacedItem, deleteFurniture, placeItem, updateFurniture } from './editApi'
import { usePlacePaths } from '../placePaths'
import type { PlanSelection } from './Plan'
import { furnitureSpot, roomCenter, turned } from './planModel'
import type { RotateResult, RotationCheck } from './usePlanSave'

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
  // 家具を時計回りに 90 度回す。上の実物も一緒に回る（位置の保存と同じ道。usePlanSave の rotate）
  rotateFurniture: (id: number) => Promise<Outcome>
  // 実物をこの部屋の真ん中に置く（向き 0、高さなし）。ほかの部屋にあれば、この部屋へ移す。
  // select が偽なら、置いた実物を選ばない（一覧の行の「この部屋に置く」。選んでいるものは変えない）
  placeItem: (itemId: number, select?: boolean) => Promise<Outcome>
  // 定義から新しい実物を作り、この部屋の真ん中に置く（向き 0、高さなし。どの結線図にも載らない）。
  // 作った実物は、図に現れたら選ばれて「詳細」に出る（placeItem と同じ道）。ケーブルの定義はサーバが 422 で断る。
  // 元は、自分の定義か、汎用・公開中の定義（DefinitionPick）。select が偽なら、作った実物を選ばない（一覧の上の入力から足す。設計書 5.17）
  createFromDefinition: (pick: DefinitionPick, select?: boolean) => Promise<Outcome>
  // 置いてある実物を 90 度回す（位置と高さは、いまの値で送る。中心は動かない）
  rotateItem: (item: Item) => Promise<Outcome>
  // 床からの高さ（null は指定なし）。位置と向きは、いまの値で送る
  setItemHeight: (item: Item, height_cm: number | null) => Promise<Outcome>
  // 実物の名前（と長さ）を変える（結線図の「詳細」と同じ ItemForm から。取り直すと、結線図の箱の名前も新しくなる）
  updateItem: (itemId: number, input: ItemUpdate) => Promise<Outcome>
  // 部屋から外す（実物は消えない）
  unplaceItem: (itemId: number) => Promise<Outcome>
  // 取り直して、部屋が無くなっていたら、理由の文を持って配置図の入口へ移る（部屋が別の画面で消されていたとき）。
  // 配置図の操作は、どれもこの 1 つの道を通る（ここの操作、位置の保存、部屋を変える・消す）
  recheck: () => void
}

// サーバの TOO_MANY は、この操作の中では家具の数（1 つの部屋に 100 個）だけ
export const TOO_MANY_FURNITURE_TEXT = '家具は 100 個までです'
// 回すと、家具か上の実物が部屋からはみ出す（画面で分かったときも、サーバの 422 のときも）
export const ROTATE_OUTSIDE_TEXT = '回すと、部屋の外に出ます'
const ROTATE_OUTSIDE: Outcome = { ok: false, fields: {}, top: ROTATE_OUTSIDE_TEXT, closed: false }
// 回すのが 422 で断られたが、取り直した内容で回せば部屋に収まる（家具か上の実物が、ほかの画面で動かされた・外された・消された）
export const CHANGED_ELSEWHERE_TEXT = 'ほかの画面で変更されていました。読み込み直しました'

// 配置図の編集の操作（結線図の useDiagramActions と同じ作り）。どれも useBusy で 1 つずつ送り、送り直さない。
// 成功したら refresh（graph の取り直し。位置の保存の途中なら、その後）を呼ぶ。
// 404 は、ページの上に文を出して取り直す。取り直した内容に、いまの部屋が無ければ、配置図の入口へ移る
// （部屋の誤りの 422（room_id の欄）も、部屋が消されたときに起きるので、同じく取り直して確かめる）
// rotate は usePlanSave の rotate（家具を回すのは、位置の保存と同じ道を通す。二重の送信は、ほかの操作と同じ useBusy で防ぐ）。
// checkRotation は usePlanSave の checkRotation（回すのが 422 のとき、取り直した内容で、はみ出しのせいかを見分ける）
export function usePlanActions(
  placeId: number,
  room: Room,
  refresh: () => Promise<void>,
  rotate: (furnitureId: number) => Promise<RotateResult>,
  checkRotation: (furnitureId: number) => RotationCheck,
): PlanActions {
  const { busy, run } = useBusy()
  const client = useQueryClient()
  // useMutation を通す（ログインの切れを、ほかの保存と同じく MutationCache で扱うため）
  const mutation = useMutation({ mutationFn: (job: () => Promise<unknown>) => job() })
  const mutateAsync = mutation.mutateAsync
  const [message, setMessage] = useState<string | null>(null)
  const [placed, setPlaced] = useState<PlanSelection | null>(null)
  const clearPlaced = useCallback(() => setPlaced(null), [])
  const roomId = room.id
  const paths = usePlacePaths()

  // 取り直して、部屋が無くなっていたら、配置図の入口へ（残った部屋か、作るフォーム）。理由の文は、移った先（PlanPage）が出す
  const recheck = useRecheck(placeId, refresh, (g) => g.rooms.some((r) => r.id === roomId), paths.plan(placeId), ROOM_GONE_TEXT)

  const failed = useCallback(
    (e: unknown, tooManyText: string = TOO_MANY_FURNITURE_TEXT): Outcome => {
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
        // 定義から置く定義が、ほかの画面で消されていた（「足す」の一覧に残さない）
        if ('definition_id' in fields) void client.invalidateQueries({ queryKey: definitionKeys.mine() })
        return { ok: false, fields, top: null, closed: false }
      }
      return { ok: false, fields: {}, top: code === 'TOO_MANY' ? tooManyText : messageFor(code), closed: false }
    },
    [recheck, client],
  )

  const perform = useCallback(
    async <T>(job: () => Promise<T>, onOk?: (result: T) => void, tooManyText?: string): Promise<Outcome> => {
      let outcome = SKIPPED
      await run(async () => {
        setMessage(null)
        try {
          const result = (await mutateAsync(job)) as T
          onOk?.(result)
          void refresh()
          outcome = { ok: true }
        } catch (e) {
          outcome = failed(e, tooManyText)
        }
      })
      return outcome
    },
    [run, mutateAsync, refresh, failed],
  )

  // 家具を回す。失敗したとき、位置・大きさ・向きは usePlanSave が元に戻し、取り直す（ログインの切れ以外は recheck も、
  // usePlanSave の onFailed から呼ばれる）。ここでは、ボタンのそばに出す文を決める。
  // 422 は、はみ出しのときも、家具か上の実物がほかの画面で外された・消されたときも、同じ欄（furniture、items）で来る。
  // 応答の文で見分けず、取り直した内容で回し直して決める：収まらなければ「回すと、部屋の外に出ます」、
  // 収まれば「ほかの画面で変更されていました…」（ボタンのそば）、家具が無くなっていれば同じ文を図の枠の知らせに（選択は消える）
  const rotateFurniture = useCallback(
    async (id: number): Promise<Outcome> => {
      let outcome = SKIPPED
      await run(async () => {
        setMessage(null)
        // 送る前の時刻（422 の後に、その後の取り直しが成功したかを見分ける）
        const sentAt = Date.now()
        try {
          const result = await rotate(id)
          outcome = result === 'outside' ? ROTATE_OUTSIDE : { ok: true }
        } catch (e) {
          const code = codeOf(e)
          if (code === 'UNAUTHENTICATED') outcome = CLOSED
          else if (code === 'NOT_FOUND') {
            setMessage(NOT_FOUND_TEXT)
            outcome = CLOSED
          } else if (code === 'VALIDATION') {
            // 失敗の後の取り直し（useGraphSave が始めたもの）を待つ。走っていれば、それに相乗りする（2 回目を送らない）
            const key = placeKeys.graph(placeId)
            await client.refetchQueries({ queryKey: key, exact: true }, { cancelRefetch: false })
            // 取り直せたか（送った後に新しい内容が届き、最後の取り直しも成功した。失敗すると status は error になる）。refetchQueries は失敗しても投げないので、状態で見る。
            // 取り直せていなければ、古い内容で計算し直さず、一般の文（ログインの切れは、MutationCache の扱いに任せて、文を出さない）
            const state = client.getQueryState<Graph>(key)
            const fresh = state !== undefined && state.status === 'success' && state.dataUpdatedAt >= sentAt
            const again = fresh ? checkRotation(id) : null
            if (again === null) {
              const failure = state?.status === 'error' && state.errorUpdatedAt > sentAt ? codeOf(state.error) : 'UNKNOWN'
              outcome = failure === 'UNAUTHENTICATED' ? CLOSED : { ok: false, fields: {}, top: messageFor(failure), closed: false }
            } else if (again === 'outside') outcome = ROTATE_OUTSIDE
            else if (again === 'fits') outcome = { ok: false, fields: {}, top: CHANGED_ELSEWHERE_TEXT, closed: false }
            else {
              setMessage(CHANGED_ELSEWHERE_TEXT)
              outcome = CLOSED
            }
          } else outcome = { ok: false, fields: {}, top: messageFor(code), closed: false }
        }
      })
      return outcome
    },
    [run, rotate, client, placeId, checkRotation],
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
      rotateFurniture,
      placeItem: (itemId, select = true) =>
        perform(
          () => placeItem(itemId, { room_id: roomId, ...roomCenter(room), rotation: 0, height_cm: null }),
          (item) => {
            if (select) setPlaced({ type: 'item', id: item.id })
          },
        ),
      createFromDefinition: (pick, select = true) =>
        perform(
          () => createPlacedItem(placeId, pick, { room_id: roomId, ...roomCenter(room), rotation: 0, height_cm: null }),
          (r) => {
            if (select) setPlaced({ type: 'item', id: r.item.id })
            // 場所の一覧（実物の数）と、定義の内容（実物の数）を古い扱いにする（結線図で置くときと同じ）
            void client.invalidateQueries({ queryKey: placeKeys.list() })
            void client.invalidateQueries({ queryKey: [...definitionKeys.all, 'detail'] })
          },
          TOO_MANY_ITEMS_TEXT,
        ),
      rotateItem: (item) => replace(item, { rotation: turned(item.rotation) }),
      setItemHeight: (item, height_cm) => replace(item, { height_cm }),
      updateItem: (itemId, input) => perform(() => updateItem(itemId, input)),
      unplaceItem: (itemId) => perform(() => placeItem(itemId, { room_id: null })),
      recheck,
    }
  }, [busy, message, placed, clearPlaced, perform, rotateFurniture, roomId, room, recheck, placeId, client])
}
