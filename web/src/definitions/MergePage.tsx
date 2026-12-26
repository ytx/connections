import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { ApiFailure } from '../api/client'
import { messageFor } from '../api/session'
import ModalLink from '../app/ModalLink'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { useModal } from '../app/useModal'
import Modal from '../ui/Modal'
import { useRequestClose } from '../ui/modalClose'
import { afterSave, definitionKeys, getDefinition, getDiff, mergeDefinition } from './api'
import { DefinitionNotFound } from './DefinitionPage'
import { titleOf } from './format'
import { emptySelection, selectAll, toggle, toMergeBody } from './merge'
import MergeSections from './MergeSections'
import type { MergeBody } from './types'

// 「差分を読み込み直す」を出す誤り（差分を見た後に、どちらかが変わった）
const RELOAD_CODES = new Set(['OTHER_CHANGED', 'VERSION_CONFLICT', 'VALIDATION'])

// 差分のモーダルの枠（見出しは「取り込む」）。guard は書きかけ（選び方を変えた）、busy は送信中
function Frame({ guard, busy, children }: { guard?: () => boolean; busy?: boolean; children: ReactNode }) {
  const { close } = useModal()
  return (
    <Modal title="取り込む" size="wide" guard={guard} busy={busy} onClose={close}>
      {children}
    </Modal>
  )
}

// 相手の定義が無い・指定されていないときの中身（文と、自分の定義の内容へのリンク）
function Missing({ message, id }: { message: string; id: number }) {
  return (
    <>
      <p>{message}</p>
      <p>
        <ModalLink to={{ kind: 'def', id }}>自分の定義へ</ModalLink>
      </p>
    </>
  )
}

// フォームの下の「やめる」。閉じるボタンと同じ道（送信中は動かない。書きかけがあれば確かめる）で、自分の定義の内容へ移る
function Cancel({ id }: { id: number }) {
  const request = useRequestClose()
  const { swap } = useModal()
  const go = () => swap({ kind: 'def', id })
  return (
    <p>
      <button type="button" onClick={() => (request ? request(go) : go())}>
        やめる
      </button>
    </p>
  )
}

// 差分のモーダル（?m=def-merge:{id}&other=<相手の id>）。自分か相手が変わったら作り直す
export default function MergeModal({ id, otherId }: { id: number; otherId: number | null }) {
  return <Merge key={`${id}:${otherId}`} id={id} otherId={otherId} />
}

function Merge({ id, otherId }: { id: number; otherId: number | null }) {
  const client = useQueryClient()
  const { swap } = useModal()
  const ready = otherId !== null
  // 自分の定義（名前と、取り込み元の更新の印のため）
  const detail = useQuery({
    queryKey: definitionKeys.detail(id),
    queryFn: () => getDefinition(id),
    enabled: ready,
  })
  // 差分は、選んでいる間に変わらないよう、裏では取り直さない。「差分を読み込み直す」でだけ取り直す
  const diff = useQuery({
    queryKey: definitionKeys.diff(id, otherId ?? 0),
    queryFn: () => getDiff(id, otherId ?? 0),
    enabled: ready,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const [selection, setSelection] = useState(emptySelection)
  const merge = useMutation({
    mutationKey: definitionKeys.writing,
    mutationFn: (body: MergeBody) => mergeDefinition(id, body),
    onSuccess: (saved) => {
      // 先に自分の定義の内容のモーダルへ移ってから、関係する問い合わせ（一覧の更新の印、探す、写しの元、図）を取り直す
      swap({ kind: 'def', id: saved.id })
      void afterSave(client, saved)
    },
  })
  // 書きかけ（選び方を変えた）。閉じる前に確かめる
  const dirty = Object.values(selection).some((keys) => keys.length > 0)
  // 送っている最中は、もう 1 回は送らない（useBusy の ref で、描き直しの前の 2 回目も止める）
  const { busy, run } = useBusy()
  const send = (body: MergeBody) => void run(() => merge.mutateAsync(body))
  const reload = () => {
    merge.reset()
    setSelection(emptySelection())
    void detail.refetch()
    void diff.refetch()
  }

  // ほかの人の定義には取り込めない。内容のモーダルへ置き換える
  const notMine = detail.data !== undefined && !detail.data.mine
  useEffect(() => {
    if (notMine) swap({ kind: 'def', id })
  }, [notMine, swap, id])

  if (detail.error && codeOf(detail.error) === 'NOT_FOUND') return <DefinitionNotFound />
  if (otherId === null) {
    return (
      <Frame>
        <Missing message="相手の定義が、指定されていません" id={id} />
      </Frame>
    )
  }
  if (notMine) return <Frame>{null}</Frame>
  const loadError = detail.error ?? diff.error
  if (loadError) {
    const code = codeOf(loadError)
    // 差分だけが 404 なら、相手の定義が無い。自分の定義が読めるまで待って、自分の定義へのリンクを出す
    if (code === 'NOT_FOUND' && !detail.error) {
      return <Frame>{detail.data ? <Missing message="相手の定義が見つかりません。消されたか、見られなくなりました" id={id} /> : <p>読み込み中…</p>}</Frame>
    }
    if (code === 'UNAUTHENTICATED') return null
    return (
      <Frame>
        <div role="alert" className="error">
          <p>{messageFor(code)}</p>
          <button type="button" onClick={reload} disabled={detail.isFetching || diff.isFetching}>
            やり直す
          </button>
        </div>
      </Frame>
    )
  }
  if (!detail.data || !diff.data) {
    return (
      <Frame>
        <p>読み込み中…</p>
      </Frame>
    )
  }

  const mine = detail.data
  const r = diff.data
  const { ports } = r.diff
  // 差分の取り直しの間は、古い差分のまま選んだり送ったりできないようにする
  const reloading = diff.isFetching
  const code = merge.error ? codeOf(merge.error) : null
  // 422 のときは、欄ごとの理由（ポートが多すぎる、など）も並べる
  const fieldMessages =
    merge.error instanceof ApiFailure && code === 'VALIDATION' ? Object.entries(merge.error.error.fields) : []
  const canConfirm = r.is_source && mine.source?.has_update === true
  const noMatch = r.diff.matched === 0 && ports.added.length > 0 && ports.missing.length > 0

  return (
    <Frame guard={() => dirty} busy={merge.isPending}>
      <article className="merge">
        <dl className="merge-names">
          <div>
            <dt>自分の定義</dt>
            <dd>
              <ModalLink to={{ kind: 'def', id: mine.id }}>{titleOf(mine)}</ModalLink>
            </dd>
          </div>
          <div>
            <dt>相手の定義</dt>
            <dd>
              <ModalLink to={{ kind: 'def', id: r.other.id }}>{titleOf(r.other)}</ModalLink>
            </dd>
          </div>
        </dl>

        {code && code !== 'UNAUTHENTICATED' && (
          <div role="alert" className="error">
            <p>{messageFor(code)}</p>
            {fieldMessages.map(([key, message]) => (
              <p key={key}>{message}</p>
            ))}
            {RELOAD_CODES.has(code) && (
              <button type="button" onClick={reload} disabled={diff.isFetching}>
                差分を読み込み直す
              </button>
            )}
          </div>
        )}

        {r.diff.empty ? (
          <div className="empty">
            <p>違いは、ありません</p>
            {canConfirm && (
              <div className="actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() => send(toMergeBody(r, emptySelection()))}
                  disabled={reloading}
                  aria-disabled={busy ? true : undefined}
                >
                  確認済みにする
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {noMatch && (
              <p className="notice">
                ポートの対応が取れません。別の製品の定義かもしれません。ポートは、すべて『相手にだけあるポート』と『自分にだけあるポート』として出ます
              </p>
            )}
            <div className="actions">
              <button type="button" onClick={() => setSelection(selectAll(r.diff))} disabled={reloading}>
                すべて選ぶ
              </button>
              <button type="button" onClick={() => setSelection(emptySelection())} disabled={reloading}>
                すべて外す
              </button>
            </div>

            <MergeSections
              diff={r.diff}
              minePorts={mine.ports}
              selection={selection}
              disabled={reloading}
              onToggle={(group, key) => setSelection((s) => toggle(s, group, key))}
            />

            {/* 長い差分の下で見失わないよう、流れる中身の下の端に付けておく（フォームの保存と同じ） */}
            <div className="actions merge-submit">
              <button
                type="button"
                className="primary"
                onClick={() => send(toMergeBody(r, selection))}
                disabled={reloading}
                aria-disabled={busy ? true : undefined}
              >
                選んだものを取り込む
              </button>
            </div>
          </>
        )}
        <Cancel id={mine.id} />
      </article>
    </Frame>
  )
}
