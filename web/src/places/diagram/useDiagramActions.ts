import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiFailure } from '../../api/client'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { definitionKeys } from '../../definitions/api'
import { addItem, connect, deleteItem, disconnect, placeKeys, swapCable, updateItem } from '../api'
import type { ConnectInput, ConnectResult, Graph, ItemUpdate, NewItem, SwapWith } from '../types'
import type { Line } from './model'
import { connectNotices } from './notices'

// 操作の結果。失敗のときは、欄の誤り（422 の fields）と、上に出す文。
// closed は、ページの側で扱った誤り（404、409 PORT_TAKEN、ログインの切れ）。開いているダイアログは閉じてよい
export type Outcome = { ok: true } | { ok: false; fields: Record<string, string>; top: string | null; closed: boolean }

export type DiagramActions = {
  // 送っている最中（ボタンを無効にする）
  busy: boolean
  // つないだ結果の警告の知らせ（消せる）
  notice: string[]
  dismissNotice: () => void
  // ページの上に出す誤りの文（404、409 PORT_TAKEN）
  message: string | null
  addItem: (input: NewItem) => Promise<Outcome>
  connect: (input: ConnectInput) => Promise<Outcome>
  updateItem: (itemId: number, input: ItemUpdate) => Promise<Outcome>
  deleteItem: (itemId: number) => Promise<Outcome>
  // 線を外す。ケーブルの線なら、2 つの結線を消す（ケーブルは残る）
  disconnect: (connectionIds: number[]) => Promise<Outcome>
  // ケーブルの線の、はさんでいるケーブルを替える
  swapCable: (line: Line, withCable: SwapWith) => Promise<Outcome>
}

export const NOT_FOUND_TEXT = '見つかりません。ほかの画面で消された可能性があります'
// サーバの TOO_MANY は、場所の数（20 個）と実物の数（300 個）で同じコード。ここは実物
export const TOO_MANY_ITEMS_TEXT = 'この場所の実物は 300 個までです'

const SKIPPED: Outcome = { ok: false, fields: {}, top: null, closed: false }
const CLOSED: Outcome = { ok: false, fields: {}, top: null, closed: true }

// 結線図の保存の操作。どれも useBusy で 1 つずつ送り（重ねて送らない）、送り直さない。
// 終わったら refresh（graph の取り直し。位置の保存と重ならないよう、ページが時期を決める）を呼び、
// 場所の一覧（実物の数）と、定義の表示（item_count）を古い扱いにする
export function useDiagramActions(placeId: number, graph: Graph, refresh: () => void): DiagramActions {
  const client = useQueryClient()
  const { busy, run } = useBusy()
  // useMutation を通す（ログインの切れを、ほかの保存と同じく MutationCache で扱うため）
  const mutation = useMutation({ mutationFn: (job: () => Promise<unknown>) => job() })
  const mutateAsync = mutation.mutateAsync
  const [notice, setNotice] = useState<string[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const graphRef = useRef(graph)
  useEffect(() => {
    graphRef.current = graph
  }, [graph])

  const failed = useCallback(
    (e: unknown): Outcome => {
      const code = codeOf(e)
      if (code === 'UNAUTHENTICATED') return CLOSED
      if (code === 'NOT_FOUND' || code === 'PORT_TAKEN') {
        setMessage(code === 'NOT_FOUND' ? NOT_FOUND_TEXT : messageFor(code))
        refresh()
        return CLOSED
      }
      const fields = e instanceof ApiFailure ? e.error.fields : {}
      if (Object.keys(fields).length > 0) return { ok: false, fields, top: null, closed: false }
      return { ok: false, fields: {}, top: code === 'TOO_MANY' ? TOO_MANY_ITEMS_TEXT : messageFor(code), closed: false }
    },
    [refresh],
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

  const showNotices = useCallback((result: ConnectResult, ends: Pick<ConnectInput, 'a' | 'b'>) => {
    setNotice(connectNotices(result, ends, graphRef.current))
  }, [])

  return useMemo(
    () => ({
      busy,
      notice,
      dismissNotice: () => setNotice([]),
      message,
      addItem: (input) => perform(() => addItem(placeId, input)),
      connect: (input) => perform(() => connect(placeId, input), (r) => showNotices(r, input)),
      updateItem: (itemId, input) => perform(() => updateItem(itemId, input)),
      deleteItem: (itemId) => perform(() => deleteItem(itemId)),
      disconnect: (ids) =>
        perform(async () => {
          try {
            for (const id of ids) await disconnect(id)
          } catch (e) {
            // 2 つ目で失敗したときも、1 つ目は消えている。図を合わせる
            refresh()
            throw e
          }
        }),
      swapCable: (line, withCable) =>
        line.cableItemId === null
          ? Promise.resolve(SKIPPED)
          : perform(() => swapCable(line.cableItemId ?? 0, withCable), (r) => showNotices(r, { a: line.from, b: line.to })),
    }),
    [busy, notice, message, perform, placeId, showNotices, refresh],
  )
}
