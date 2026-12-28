import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { afterShareChanged, deleteShare, placeEditKey, putShare } from './placesApi'

type Props = { place: { id: number; name: string; share_token: string | null } }

// 確かめている操作（作り直す、無効にする）
type Confirm = 'renew' | 'stop'
// 描いた後に焦点を移す先
type FocusTo = 'create' | 'copy' | 'renew' | 'stop' | 'cancel'

const CONFIRM_TEXT: Record<Confirm, string> = { renew: '作り直す', stop: '無効にする' }

// 公開リンクの URL（設計書 5.19。/s/{合言葉}）
const urlOf = (token: string) => `${location.origin}/s/${token}`

// 送信中のボタン（aria-disabled。焦点は残る）
const lockedProps = (locked: boolean) => ({ 'aria-disabled': locked ? true : undefined })

// 場所のモーダルの、場所の行の中の公開リンク（設計書 5.19）。
// 無いとき：「公開リンクを作る」。あるとき：読むだけの欄に URL、「写す」「作り直す」「無効にする」。
// 作り直す・無効にするは、押すと、その場で確かめる（前のリンクは開けなくなる）。成功したら、場所の一覧の問い合わせを書き替える。
// 失敗は、その場に文を出す。ボタンの名前には、場所の名前を入れる（一覧の中に、同じ名前のボタンが並ばないように。見える文は短いまま）
export default function ShareLink({ place }: Props) {
  const client = useQueryClient()
  const id = useId()
  const token = place.share_token
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [copied, setCopied] = useState(false)
  const { busy: sending, run } = useBusy()
  // 場所のモーダルのほかの書き込み（作る、名前を変える、消す、ほかの行の公開リンク）を送っている間も、押せない
  const busy = useIsMutating({ mutationKey: placeEditKey }) > 0 || sending
  const input = useRef<HTMLInputElement>(null)
  const buttons = useRef<Partial<Record<FocusTo, HTMLButtonElement | null>>>({})
  const focusTo = useRef<FocusTo | null>(null)
  const save = useMutation({
    mutationKey: placeEditKey,
    mutationFn: async (kind: 'put' | 'delete'): Promise<string | null> => {
      if (kind === 'put') return putShare(place.id)
      await deleteShare(place.id)
      return null
    },
    onSuccess: (next) => {
      afterShareChanged(client, place.id, next)
      setConfirm(null)
      setCopied(false)
      focusTo.current = next === null ? 'create' : 'copy'
    },
  })
  const code = save.error ? codeOf(save.error) : null
  // 鍵の切れは、案内の画面に任せる
  const error = code === null || code === 'UNAUTHENTICATED' ? null : messageFor(code)

  // 成功の後は、確かめが閉じるのと、一覧の書き替え（合言葉が替わる）が、別の描画で届くことがある。行き先のボタンが描かれるまで待つ
  useEffect(() => {
    const to = focusTo.current
    const el = to === null ? null : buttons.current[to]
    if (!el) return
    focusTo.current = null
    el.focus()
  }, [confirm, token])

  const send = (kind: 'put' | 'delete') => {
    if (busy) return
    setCopied(false)
    void run(() => save.mutateAsync(kind))
  }
  const open = (next: Confirm) => {
    if (busy) return
    save.reset()
    focusTo.current = 'cancel'
    setConfirm(next)
  }
  const cancel = () => {
    if (busy || confirm === null) return
    focusTo.current = confirm
    setConfirm(null)
  }
  // Esc は、確かめだけを閉じる（モーダルは閉じない。Modal は、preventDefault された Esc を見ない）
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    cancel()
  }
  // 写す。クリップボードが無い・断られたときは、欄を選んだ状態にする（利用者が自分で写せる）
  const copy = async () => {
    if (token === null) return
    setCopied(false)
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') throw new Error('no clipboard')
      await navigator.clipboard.writeText(urlOf(token))
      setCopied(true)
    } catch {
      input.current?.focus()
      input.current?.select()
    }
  }

  const ref = (key: FocusTo) => (el: HTMLButtonElement | null) => {
    buttons.current[key] = el
  }
  const alert = error && (
    <p role="alert" className="error">
      {error}
    </p>
  )

  if (token === null) {
    return (
      <div className="place-share place-row-wide">
        {alert}
        <button type="button" ref={ref('create')} aria-label={`${place.name}の公開リンクを作る`} {...lockedProps(busy)} onClick={() => send('put')}>
          公開リンクを作る
        </button>
      </div>
    )
  }

  return (
    <div className="place-share place-row-wide">
      <label htmlFor={`${id}-url`} className="field-label">
        公開リンク
      </label>
      <div className="place-share-row">
        <input
          ref={input}
          id={`${id}-url`}
          aria-label={`${place.name}の公開リンク`}
          readOnly
          value={urlOf(token)}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" ref={ref('copy')} aria-label={`${place.name}の公開リンクを写す`} onClick={() => void copy()}>
          写す
        </button>
      </div>
      <p role="status" className="place-share-status">
        {copied ? '写しました' : ''}
      </p>
      {confirm === null ? (
        <>
          {alert}
          <div className="actions">
            <button type="button" ref={ref('renew')} aria-label={`${place.name}の公開リンクを作り直す`} {...lockedProps(busy)} onClick={() => open('renew')}>
              作り直す
            </button>
            <button type="button" ref={ref('stop')} aria-label={`${place.name}の公開リンクを無効にする`} {...lockedProps(busy)} onClick={() => open('stop')}>
              無効にする
            </button>
          </div>
        </>
      ) : (
        <div role="group" aria-label={`${place.name}の公開リンクを${CONFIRM_TEXT[confirm]}`} className="confirm" onKeyDown={onEscape}>
          <p>前のリンクは、開けなくなります</p>
          {alert}
          <div className="actions">
            <button type="button" className="danger" {...lockedProps(busy)} onClick={() => send(confirm === 'renew' ? 'put' : 'delete')}>
              {CONFIRM_TEXT[confirm]}
            </button>
            <button type="button" ref={ref('cancel')} {...lockedProps(busy)} onClick={cancel}>
              やめる
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
