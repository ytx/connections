import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiFailure } from '../../api/client'
import { MAX_DEFINITIONS, messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { definitionKeys } from '../../definitions/api'
import { addItem, bypassCable, connect, deleteItem, disconnect, insertCable, moveConnection, placeKeys, swapCable, updateItem } from '../api'
import type { End, Graph, ItemUpdate, NewItem, Position, SwapWith } from '../types'
import { useGraphSave } from '../useGraphSave'
import { putOnDiagram, saveLineShift, takeOffDiagram } from './diagramApi'
import { familyLabel, type Family } from '../families'
import { allLines, type Line } from './model'
import { CLOSED, MAX_ITEMS, NOT_FOUND_TEXT, SKIPPED, TOO_MANY_ITEMS_TEXT, unplacedText, type Outcome } from '../outcome'
import { connectNotices, info, joinedNotices, warning, type Notice } from './notices'

// 結果の形と、文のまとめ方は、配置図と共通（../outcome）。これまでどおり、ここからも使える
export { TOO_MANY_ITEMS_TEXT, unplacedText, type Outcome } from '../outcome'

export type DiagramActions = {
  // 送っている最中（ボタンを無効にする）
  busy: boolean
  // つないだ結果の知らせ（消せる）。うまくいったこと（info）と、警告（warning）
  notice: Notice[]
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
  // 端子から端子へ引いてつなぐ。いつも自動（サーバが、合う汎用のケーブルがあれば、はさむ。無ければ直接）。
  // at は、ケーブルが入ったときに、その実物を開いている図に載せる位置。失敗の文は、ページの知らせの場所（message）に出す
  connect: (ends: { a: End; b: End }, at: { x: number; y: number }) => Promise<Outcome>
  // つないだばかりの結線の id（ケーブルが入れば 2 つ）。図が、取り直した後に、その線を選び終えたら clearJoined() で消す。
  // 選ばなかった（「詳細」に書きかけがある）ときは clearJoined(true)：そのことを知らせに足す
  joined: number[] | null
  clearJoined: (kept?: boolean) => void
  updateItem: (itemId: number, input: ItemUpdate) => Promise<Outcome>
  deleteItem: (itemId: number) => Promise<Outcome>
  // 線を外す。ケーブルの線なら、2 つの結線を消す（ケーブルは残る）
  disconnect: (connectionIds: number[]) => Promise<Outcome>
  // ケーブルの線の、はさんでいるケーブルを替える
  swapCable: (line: Line, withCable: SwapWith) => Promise<Outcome>
  // ケーブルの線を、直接つなぐに変える（汎用のケーブルの写しで、名前も長さも入れていないものは、一緒に消える）
  bypass: (line: Line) => Promise<Outcome>
  // 直接の線に、ケーブルをはさむ。定義から作るときは、at に置く（開いている図に載せる）
  insertCable: (line: Line, pick: SwapWith, at: { x: number; y: number }) => Promise<Outcome>
  // 線の片方の端（end）を、別の端子（to）へ挿し直す。替える結線は、直接の線ならその結線、ケーブルの線なら end の側の結線
  // （from の側が 1 つ目）。うまくいったら、取り直した後に、その線を選び直す（joined。直接の線は key が変わる）。
  // 失敗の文は、つなぐと同じく、ページの知らせの場所（message）に出す
  replug: (line: Line, end: 'from' | 'to', to: End) => Promise<Outcome>
  // 線の縦の線分のずれ（dx。図の座標）を、開いている図に保存する。−2000〜2000 に収め、整数に丸める。
  // 線の 1 つ目の結線で保存し、ほかの結線に行があれば、同じ本文で消す。先に graph の控えを書き替え、失敗したら戻して、
  // ページの知らせの場所に LINE_SHIFT_FAILED_TEXT を出す（位置の保存と同じ流儀）。送っている最中の印（busy）は立てない
  shiftLine: (line: Line, dx: number) => Promise<Outcome>
}

// 線のずれの範囲（サーバの DiagramLineInput と同じ）
export const MAX_LINE_SHIFT = 2000

export const LINE_SHIFT_FAILED_TEXT = '線の位置を保存できませんでした'

// 線のずれの保存の値（送り先の図と、結線ごとの dx。dx 0 は行を消す）。先頭が線の 1 つ目の結線
type LineShift = { diagramId: number; rows: { connection_id: number; dx: number }[] }

// graph の線のずれの行を、value のとおりに書き替える（dx 0 は消す。並びは diagram_id、connection_id の順）
function withLineShift(graph: Graph, { diagramId, rows }: LineShift): Graph {
  const touched = new Set(rows.map((r) => r.connection_id))
  const kept = graph.diagram_lines.filter((r) => r.diagram_id !== diagramId || !touched.has(r.connection_id))
  const added = rows.filter((r) => r.dx !== 0).map((r) => ({ diagram_id: diagramId, connection_id: r.connection_id, dx: r.dx }))
  return {
    ...graph,
    diagram_lines: [...kept, ...added].sort((a, b) => a.diagram_id - b.diagram_id || a.connection_id - b.connection_id),
  }
}

// サーバの TOO_MANY は、場所の数（20 個）と実物の数（300 個）で同じコード。ここは実物（TOO_MANY_ITEMS_TEXT。../outcome）
// 線を引いてつなぐ（自動）ときの TOO_MANY は、実物の数か、定義の数（汎用のケーブルの写しを作るとき）。
// 画面からは、どちらの上限かが確実には分からない（取り違えると、要らない定義を消しに行かせてしまう）ので、両方に当てはまる文にする
export const TOO_MANY_JOIN_TEXT = `実物（1 つの場所に ${MAX_ITEMS} 個まで）か、定義（${MAX_DEFINITIONS} 個まで）が上限です。どちらかを減らしてから、もう一度つないでください`

// 「詳細」に書きかけがあるので、つないだ線を選ばなかった
export const JOINED_KEPT_TEXT = 'つなぎました。「詳細」の書きかけを残すため、つないだ線は選んでいません'

// 種類で絞っている間に、その仲間でない端子どうしをつないだ（つないだ線が、いまの図に出ない）
export const hiddenByFilterText = (only: Family) => `つなぎました。いまの絞り込み（${familyLabel(only)}）では表示されません`
// 種類で絞っている間に挿し直して、その線が、いまの図に出ない（「挿し直しました」の文に替えて出す）
export const replugHiddenByFilterText = (only: Family) => `挿し直しました。いまの絞り込み（${familyLabel(only)}）では表示されません`

// 線の端を、別の端子へ挿し直した
export const REPLUGGED_TEXT = '挿し直しました'

export const PARTLY_UNPLUGGED_TEXT = '片方は外しましたが、もう片方を外せませんでした。もう一度、外してください'

// ケーブルの線を外す途中で、1 つ目の結線は消えたが、2 つ目を消せなかった
class PartlyUnplugged extends Error {}

// 結線図の保存の操作。どれも useBusy で 1 つずつ送り（重ねて送らない）、送り直さない。
// 終わったら refresh（graph の取り直し。位置の保存と重ならないよう、ページが時期を決める）を呼び、
// 場所の一覧（実物の数）と、定義の表示（item_count）を古い扱いにする。
// 404 と、図の誤りの 422（diagram_id の欄）は、recheck（取り直して、開いている図が無くなっていれば、理由の文を持って入口へ移る。
// 配置図の部屋と同じ道）を呼ぶ。
// only（種類で絞っている仲間）は、つないだ線が、いまの絞り込みで見えないときに知らせるため（つなぐ操作は止めない）
export function useDiagramActions(
  placeId: number,
  diagramId: number,
  graph: Graph,
  refresh: () => void | Promise<void>,
  recheck: () => void,
  only: Family | null = null,
): DiagramActions {
  const client = useQueryClient()
  const { busy, run } = useBusy()
  // useMutation を通す（ログインの切れを、ほかの保存と同じく MutationCache で扱うため）
  const mutation = useMutation({ mutationFn: (job: () => Promise<unknown>) => job() })
  const mutateAsync = mutation.mutateAsync
  const [notice, setNotice] = useState<Notice[]>([])
  // 種類で絞っている間につないだ結線（取り直した graph で、その線がいまの絞り込みで見えるかを決めてから知らせる）
  // replugged：挿し直した（知らせは「挿し直しました」に替えて出す）
  const [filtered, setFiltered] = useState<{ ids: number[]; only: Family; replugged: boolean } | null>(null)
  // 絞り方を変えたら、その知らせは消す（前の絞り方の名前のまま残さない。元の絞り方に戻しても、出し直さない）
  const [filteredFor, setFilteredFor] = useState(only)
  if (filteredFor !== only) {
    setFilteredFor(only)
    setFiltered(null)
  }
  // 線を引いてつないだばかりの結線（図が、その線を選ぶ）
  const [joined, setJoined] = useState<number[] | null>(null)
  const clearJoined = useCallback((kept = false) => {
    setJoined(null)
    if (kept) setNotice((n) => (n.some((x) => x.text === JOINED_KEPT_TEXT) ? n : [...n, info(JOINED_KEPT_TEXT)]))
  }, [])
  const [message, setMessage] = useState<string | null>(null)
  const [placed, setPlaced] = useState<number | null>(null)
  const clearPlaced = useCallback(() => setPlaced(null), [])
  // 最後に頼んだ取り直し（ページの refresh が返す、取り直しが終わったときに解決する Promise）
  const lastRefresh = useRef<void | Promise<void>>(undefined)
  const graphRef = useRef(graph)
  useEffect(() => {
    graphRef.current = graph
  }, [graph])

  // 線のずれの保存（位置の保存と同じく、先に控えを書き替え、失敗したら戻して取り直す。場所ごとに、順に送る）
  const lineSave = useGraphSave<LineShift>(placeId, {
    send: ({ diagramId: id, rows }) =>
      saveLineShift(
        id,
        rows[0].connection_id,
        rows[0].dx,
        rows.slice(1).map((r) => r.connection_id),
      ),
    apply: withLineShift,
    previous: (g, { diagramId: id, rows }) => ({
      diagramId: id,
      rows: rows.map((r) => ({
        connection_id: r.connection_id,
        dx: g?.diagram_lines.find((x) => x.diagram_id === id && x.connection_id === r.connection_id)?.dx ?? 0,
      })),
    }),
    onFailed: () => {
      setMessage(LINE_SHIFT_FAILED_TEXT)
      recheck()
    },
    // 1 つずつ順に送る（前の保存の応答の後に、次を送る。続けて動かした保存が、サーバで入れ違わないように）
    scope: `diagram-lines-${placeId}`,
  })
  const saveShift = lineSave.mutateAsync
  const shiftLine = useCallback(
    async (line: Line, dx: number): Promise<Outcome> => {
      const [first, ...rest] = line.connectionIds
      if (first === undefined) return SKIPPED
      const value = Math.min(MAX_LINE_SHIFT, Math.max(-MAX_LINE_SHIFT, Math.round(dx))) || 0
      // 線のほかの結線で、行があるものは消す（控えの graph で見る。取り直す前の、先に書き替えた行も入る）
      const current = client.getQueryData<Graph>(placeKeys.graph(placeId)) ?? graphRef.current
      const clear = rest.filter((id) => current.diagram_lines.some((r) => r.diagram_id === diagramId && r.connection_id === id))
      setMessage(null)
      try {
        await saveShift({ diagramId, rows: [{ connection_id: first, dx: value }, ...clear.map((id) => ({ connection_id: id, dx: 0 }))] })
        return { ok: true }
      } catch {
        return CLOSED
      }
    },
    [client, placeId, diagramId, saveShift],
  )

  const failed = useCallback(
    (e: unknown, tooManyText: string): Outcome => {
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
        // 載せる実物が、ほかの画面で消されていた（一覧に残さない）
        else if ('items' in fields) refresh()
        // 載せる・はさむ定義が、ほかの画面で消されていた（入力の候補に残さない）
        if ('definition_id' in fields) void client.invalidateQueries({ queryKey: definitionKeys.mine() })
        return { ok: false, fields, top: null, closed: false }
      }
      return { ok: false, fields: {}, top: code === 'TOO_MANY' ? tooManyText : messageFor(code), closed: false }
    },
    [refresh, recheck, client],
  )

  const perform = useCallback(
    async <T,>(job: () => Promise<T>, onOk?: (result: T) => void, tooManyText = TOO_MANY_ITEMS_TEXT): Promise<Outcome> => {
      let outcome = SKIPPED
      await run(async () => {
        setMessage(null)
        try {
          const result = (await mutateAsync(job)) as T
          onOk?.(result)
          lastRefresh.current = refresh()
          void client.invalidateQueries({ queryKey: placeKeys.list() })
          void client.invalidateQueries({ queryKey: [...definitionKeys.all, 'detail'] })
          outcome = { ok: true }
        } catch (e) {
          outcome = failed(e, tooManyText)
        }
      })
      return outcome
    },
    [run, mutateAsync, refresh, client, failed],
  )

  // つないだ・替えた後の知らせ。checkFilter は、つないだ線が、いまの絞り込みで見えるかを確かめるか。replugged は、挿し直したか
  const showNotices = useCallback(
    (texts: Notice[], ids: number[], checkFilter: boolean, replugged = false) => {
      setNotice(texts)
      setFiltered(checkFilter && only !== null ? { ids, only, replugged } : null)
    },
    [only],
  )
  // つないだ線が、いまの絞り込みで見えないときの知らせ。取り直した graph に新しい結線が入ってから、
  // その結線を含む図の 1 本の線（ケーブルの箱が線にまとまれば、先の機器の端子までの線）の仲間で決める。
  // 取り直しを待つ間は出さない。ほかの知らせ（次につなぐ、ケーブルを替える）や「知らせを閉じる」で消える
  const hiddenText = useMemo(() => {
    if (filtered === null) return null
    const ids = new Set(graph.connections.map((c) => c.id))
    if (!filtered.ids.every((id) => ids.has(id))) return null
    try {
      const line = allLines(graph).find((l) => l.connectionIds.some((id) => filtered.ids.includes(id)))
      if (!line || line.families.includes(filtered.only)) return null
      return filtered.replugged ? replugHiddenByFilterText(filtered.only) : hiddenByFilterText(filtered.only)
    } catch {
      return null
    }
  }, [filtered, graph])
  // 「表示されません」は、つないだこと（うまくいった）の知らせ。警告ではない。
  // 挿し直したときは、「挿し直しました」を、その 1 つの文に替える（「挿し直しました つなぎました。…」と重ねない）
  const notices = useMemo(() => {
    if (hiddenText === null) return notice
    if (filtered?.replugged) return notice.map((n) => (n.kind === 'info' && n.text === REPLUGGED_TEXT ? info(hiddenText) : n))
    return [...notice, info(hiddenText)]
  }, [notice, hiddenText, filtered])

  // つないだ・挿し直した後：取り直しに失敗した（終わったのに、つないだ結線が graph に無い）ときは、その線を選ぶのをやめる
  // （後で別の操作の取り直しが成功した時点で、利用者がその間に選んだものを置き換えないように）。
  // 選ぶ画面が無いので、断られた文（422 の欄 b など）は、ページの知らせの場所に出す
  const afterJoin = useCallback(
    (outcome: Outcome, ids: number[]): Outcome => {
      if (outcome === SKIPPED) return outcome
      const refreshed = lastRefresh.current
      if (outcome.ok && refreshed) {
        void refreshed.then(() => {
          const g = client.getQueryData<Graph>(placeKeys.graph(placeId))
          const have = new Set(g?.connections.map((c) => c.id) ?? [])
          if (g && !ids.every((id) => have.has(id))) setJoined((current) => (current === ids ? null : current))
        })
      }
      if (!outcome.ok && !outcome.closed) setMessage(unplacedText(outcome))
      return outcome
    },
    [client, placeId],
  )

  return useMemo(
    () => ({
      busy,
      notice: notices,
      dismissNotice: () => {
        setNotice([])
        setFiltered(null)
      },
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
      connect: async (ends, at) => {
        let ids: number[] = []
        const outcome = await perform(
          () => connect(placeId, { a: ends.a, b: ends.b, via: { auto: true, x: at.x, y: at.y } }, diagramId),
          (r) => {
            ids = r.connections.map((c) => c.id)
            showNotices(joinedNotices(r, ends, graphRef.current), ids, true)
            setJoined(ids)
          },
          TOO_MANY_JOIN_TEXT,
        )
        // 汎用のケーブルの写しが、自分の定義に増えることがある（後の結線が失敗しても、写しは残る）。
        // ケーブルを選ぶ一覧（CableChooser）と、定義の画面を、古いままにしない
        if (outcome !== SKIPPED) void client.invalidateQueries({ queryKey: definitionKeys.all })
        return afterJoin(outcome, ids)
      },
      replug: async (line, end, to) => {
        const connectionId = line.cableItemId === null ? line.connectionIds[0] : line.connectionIds[end === 'from' ? 0 : 1]
        if (connectionId === undefined) return SKIPPED
        let ids: number[] = []
        const outcome = await perform(
          () => moveConnection(connectionId, line[end], to),
          (r) => {
            ids = r.connections.map((c) => c.id)
            // 警告（形・オス・メス、向き）は、図の 1 本の線としての両端（残る側の端と、挿す先）で決める
            const ends = { a: line[end === 'from' ? 'to' : 'from'], b: to }
            showNotices([info(REPLUGGED_TEXT), ...connectNotices(r, ends, graphRef.current).map(warning)], ids, true, true)
            setJoined(ids)
          },
        )
        return afterJoin(outcome, ids)
      },
      joined,
      clearJoined,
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
      // 定義から作った替わりのケーブルは、サーバが、元のケーブルが載っている図の全部に載せる（同じ要求の中で。画面は送らない）
      swapCable: (line, withCable) =>
        line.cableItemId === null
          ? Promise.resolve(SKIPPED)
          : perform(
              () => swapCable(line.cableItemId ?? 0, withCable),
              (result) => showNotices(connectNotices(result, { a: line.from, b: line.to }, graphRef.current).map(warning), [], false),
            ),
      bypass: (line) =>
        line.cableItemId === null
          ? Promise.resolve(SKIPPED)
          : perform(
              () => bypassCable(line.cableItemId ?? 0),
              (result) => {
                const direct = { connections: result.connections, item: null, definition: null }
                showNotices(
                  connectNotices(direct, { a: line.from, b: line.to }, graphRef.current).map(warning),
                  result.connections.map((c) => c.id),
                  true,
                )
              },
            ),
      insertCable: (line, pick, at) =>
        line.cableItemId !== null || line.connectionIds.length !== 1
          ? Promise.resolve(SKIPPED)
          : perform(
              () =>
                insertCable(
                  line.connectionIds[0],
                  pick.item_id !== undefined ? { item_id: pick.item_id } : { definition_id: pick.definition_id, x: at.x, y: at.y },
                  diagramId,
                ),
              (result) =>
                showNotices(joinedNotices(result, { a: line.from, b: line.to }, graphRef.current), result.connections.map((c) => c.id), true),
            ),
      shiftLine,
    }),
    [busy, notices, message, placed, clearPlaced, joined, clearJoined, perform, placeId, diagramId, showNotices, client, afterJoin, shiftLine],
  )
}
