import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiFailure } from '../../api/client'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { definitionKeys } from '../../definitions/api'
import { addItem, connect, deleteItem, disconnect, placeKeys, swapCable, updateItem } from '../api'
import type { ConnectInput, ConnectResult, Graph, ItemUpdate, NewItem, Position, SwapWith } from '../types'
import { putOnDiagram, takeOffDiagram } from './diagramApi'
import type { Line } from './model'
import { CLOSED, NOT_FOUND_TEXT, SKIPPED, type Outcome } from '../outcome'
import { connectNotices } from './notices'
import { cableMidpoint } from './placement'

// 結果の形と、文のまとめ方は、配置図と共通（../outcome）。これまでどおり、ここからも使える
export { unplacedText, type Outcome } from '../outcome'

export type DiagramActions = {
  // 送っている最中（ボタンを無効にする）
  busy: boolean
  // つないだ結果の警告の知らせ（消せる）
  notice: string[]
  dismissNotice: () => void
  // ページの上に出す誤りの文（404、409 PORT_TAKEN）
  message: string | null
  // 定義から実物を作り、開いている図に載せる
  addItem: (input: NewItem) => Promise<Outcome>
  // 場所の実物を、開いている図に載せる（位置つき。1 回で送る）
  putOn: (positions: Position[]) => Promise<Outcome>
  // 開いている図から外す（実物と結線は残る）
  takeOff: (itemId: number) => Promise<Outcome>
  // 画面から置いた・載せたばかりの実物の id（図が見せ終えたら clearPlaced で消す）。ケーブルをはさんで作った実物は入れない
  placed: number | null
  clearPlaced: () => void
  connect: (input: ConnectInput) => Promise<Outcome>
  updateItem: (itemId: number, input: ItemUpdate) => Promise<Outcome>
  deleteItem: (itemId: number) => Promise<Outcome>
  // 線を外す。ケーブルの線なら、2 つの結線を消す（ケーブルは残る）
  disconnect: (connectionIds: number[]) => Promise<Outcome>
  // ケーブルの線の、はさんでいるケーブルを替える
  swapCable: (line: Line, withCable: SwapWith) => Promise<Outcome>
}

// サーバの TOO_MANY は、場所の数（20 個）と実物の数（300 個）で同じコード。ここは実物
export const TOO_MANY_ITEMS_TEXT = 'この場所の実物は 300 個までです'

// ケーブルを定義から替えたが、替わりのケーブルを開いている図に載せられなかった（替えたことは成功として扱う）
export const SWAPPED_BUT_OFF_TEXT = 'ケーブルは替えましたが、この図に載せられませんでした。「足す」のタブから載せられます'

export const PARTLY_UNPLUGGED_TEXT = '片方は外しましたが、もう片方を外せませんでした。もう一度、外してください'

// ケーブルの線を外す途中で、1 つ目の結線は消えたが、2 つ目を消せなかった
class PartlyUnplugged extends Error {}

// 結線図の保存の操作。どれも useBusy で 1 つずつ送り（重ねて送らない）、送り直さない。
// 終わったら refresh（graph の取り直し。位置の保存と重ならないよう、ページが時期を決める）を呼び、
// 場所の一覧（実物の数）と、定義の表示（item_count）を古い扱いにする。
// 404 と、図の誤りの 422（diagram_id の欄）は、recheck（取り直して、開いている図が無くなっていれば、理由の文を持って入口へ移る。
// 配置図の部屋と同じ道）を呼ぶ
export function useDiagramActions(
  placeId: number,
  diagramId: number,
  graph: Graph,
  refresh: () => void,
  recheck: () => void,
): DiagramActions {
  const client = useQueryClient()
  const { busy, run } = useBusy()
  // useMutation を通す（ログインの切れを、ほかの保存と同じく MutationCache で扱うため）
  const mutation = useMutation({ mutationFn: (job: () => Promise<unknown>) => job() })
  const mutateAsync = mutation.mutateAsync
  const [notice, setNotice] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [placed, setPlaced] = useState<number | null>(null)
  const clearPlaced = useCallback(() => setPlaced(null), [])
  const graphRef = useRef(graph)
  useEffect(() => {
    graphRef.current = graph
  }, [graph])

  const failed = useCallback(
    (e: unknown): Outcome => {
      if (e instanceof PartlyUnplugged) {
        // 線は、片側だけつながったケーブルの箱になる。パネルは消えるので、ページに出す
        setMessage(PARTLY_UNPLUGGED_TEXT)
        refresh()
        return CLOSED
      }
      const code = codeOf(e)
      if (code === 'UNAUTHENTICATED') return CLOSED
      if (code === 'NOT_FOUND') {
        setMessage(NOT_FOUND_TEXT)
        recheck()
        return CLOSED
      }
      if (code === 'PORT_TAKEN') {
        setMessage(messageFor(code))
        refresh()
        return CLOSED
      }
      const fields = e instanceof ApiFailure ? e.error.fields : {}
      if (Object.keys(fields).length > 0) {
        if ('diagram_id' in fields) recheck()
        // 載せる実物が、ほかの画面で消されていた（「足す」の一覧に残さない）
        else if ('items' in fields) refresh()
        return { ok: false, fields, top: null, closed: false }
      }
      return { ok: false, fields: {}, top: code === 'TOO_MANY' ? TOO_MANY_ITEMS_TEXT : messageFor(code), closed: false }
    },
    [refresh, recheck],
  )

  const perform = useCallback(
    async <T,>(job: () => Promise<T>, onOk?: (result: T) => void): Promise<Outcome> => {
      let outcome = SKIPPED
      await run(async () => {
        setMessage(null)
        try {
          const result = (await mutateAsync(job)) as T
          onOk?.(result)
          refresh()
          void client.invalidateQueries({ queryKey: placeKeys.list() })
          void client.invalidateQueries({ queryKey: [...definitionKeys.all, 'detail'] })
          outcome = { ok: true }
        } catch (e) {
          outcome = failed(e)
        }
      })
      return outcome
    },
    [run, mutateAsync, refresh, client, failed],
  )

  // ケーブルを定義から替えたとき、替わりのケーブルを載せる位置：元のケーブルがこの図に行を持てば、その位置。
  // 無ければ、この図の両端の箱の中ほど（線になるので見えないが、片方を外すと、箱としてこの図に現れる）
  const spotOf = useCallback(
    (line: Line) => {
      const rows = graphRef.current.diagram_items.filter((r) => r.diagram_id === diagramId)
      const at = (itemId: number | null) => rows.find((r) => r.item_id === itemId)
      const own = at(line.cableItemId)
      if (own) return { x: own.x, y: own.y }
      return cableMidpoint(at(line.from.item_id) ?? { x: 0, y: 0 }, at(line.to.item_id) ?? { x: 0, y: 0 })
    },
    [diagramId],
  )

  const showNotices = useCallback((result: ConnectResult, ends: Pick<ConnectInput, 'a' | 'b'>) => {
    setNotice(connectNotices(result, ends, graphRef.current))
  }, [])

  return useMemo(
    () => ({
      busy,
      notice,
      dismissNotice: () => setNotice([]),
      message,
      addItem: (input) => perform(() => addItem(placeId, input, diagramId), (r) => setPlaced(r.item.id)),
      putOn: (positions) =>
        perform(
          () => putOnDiagram(diagramId, positions),
          () => setPlaced(positions.length === 1 ? positions[0].id : null),
        ),
      takeOff: (itemId) => perform(() => takeOffDiagram(diagramId, itemId)),
      placed,
      clearPlaced,
      connect: (input) => perform(() => connect(placeId, input, diagramId), (r) => showNotices(r, input)),
      updateItem: (itemId, input) => perform(() => updateItem(itemId, input)),
      deleteItem: (itemId) => perform(() => deleteItem(itemId)),
      disconnect: (ids) =>
        perform(async () => {
          for (const [i, id] of ids.entries()) {
            try {
              await disconnect(id)
            } catch (e) {
              // 2 つ目で失敗したときは、1 つ目は消えている（ほかの画面で消されていた・ログインが切れた、は、それぞれの扱い）
              const code = codeOf(e)
              if (i > 0 && code !== 'NOT_FOUND' && code !== 'UNAUTHENTICATED') throw new PartlyUnplugged()
              throw e
            }
          }
        }),
      // 定義から作った替わりのケーブルは、開いている図に載せる（サーバは、まだ、どの図にも載せないため。Task 6 でサーバの 1 回にまとめる）。
      // 替えるのが成功したら、載せるのが失敗しても、成功として扱う（取り直し、知らせ）。載せる失敗は、ページに別の文で出す。
      // 図が消されていた（404）なら確かめ直す。ログインの切れは、ほかの失敗と同じ扱い（投げ直して、MutationCache に任せる）
      swapCable: (line, withCable) =>
        line.cableItemId === null
          ? Promise.resolve(SKIPPED)
          : perform(
              async () => {
                const spot = spotOf(line)
                const result = await swapCable(line.cableItemId ?? 0, withCable)
                let off: 'gone' | 'failed' | null = null
                if (result.item) {
                  try {
                    await putOnDiagram(diagramId, [{ id: result.item.id, ...spot }])
                  } catch (e) {
                    const code = codeOf(e)
                    if (code === 'UNAUTHENTICATED') throw e
                    off = code === 'NOT_FOUND' ? 'gone' : 'failed'
                  }
                }
                return { result, off }
              },
              ({ result, off }) => {
                showNotices(result, { a: line.from, b: line.to })
                if (off === 'failed') setMessage(SWAPPED_BUT_OFF_TEXT)
                if (off === 'gone') recheck()
              },
            ),
    }),
    [busy, notice, message, placed, clearPlaced, perform, placeId, diagramId, showNotices, spotOf, recheck],
  )
}
