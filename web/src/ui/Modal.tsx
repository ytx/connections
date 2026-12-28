import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import IconButton from './IconButton'
import { IconClose } from './icons'
import { ModalClose } from './modalClose'

type Props = {
  title: string
  onClose: () => void
  // narrow：設定など。wide：定義のフォームなど
  size?: 'narrow' | 'wide'
  // 閉じる前に呼ぶ。真を返す間（書きかけがある間）は、閉じる前に確かめる。読み込み直し・タブを閉じるときも、ブラウザの確かめを求める。
  // 持ち主の状態から作る（描くたびに呼ぶので、副作用を持たない）
  guard?: () => boolean
  // 送信中など、閉じられない間は真。Esc と閉じるボタンを無視し、閉じるボタンは aria-disabled
  busy?: boolean
  // 中身の、ダイアログの説明にする要素の id（焦点は最初の欄に入るので、上の知らせを、読み上げで聞けるように）
  describedBy?: string
  // 開いたとき、最初の欄へ焦点を入れる（既定）。偽なら、閉じるボタンへ（一覧が先にあるモーダルで、下の欄へ飛ばないように）
  focusField?: boolean
  children: ReactNode
}

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'

function focusables(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.matches(':disabled') && !el.closest('[inert], [hidden]'))
}

// 閉じたとき、開いたものが無ければ、ページの本文へ焦点を戻す
function focusFallback() {
  const main = document.querySelector<HTMLElement>('#root main')
  if (!main) return
  if (!main.hasAttribute('tabindex')) main.tabIndex = -1
  main.focus()
}

// 図のページの上に開くモーダル（設計書 5.14）。
// アプリの根（#root）の外（body の直下）に出し、開いている間は #root を inert にする（後ろは押せない、焦点も入らない）。
// 背景を押しても閉じない。Esc と閉じるボタンで閉じる。キーの繰り返し（押しっぱなし）の Esc は無視する。
// 決まり：
// - 1 度に 1 つだけ描く。描くのは、枠の Modals（?m= を読む所）からだけ（#root の inert を、1 つの Modal が付け外しする）
// - 中に置く確かめ（DeleteButton、退会の確かめなど）は、Esc を受けて自分だけを閉じるとき、preventDefault を呼ぶ
//   （この部品の Esc は document の keydown で受け、defaultPrevented なら何もしない）
// - 開いている間、#root の中の知らせ（role="status" など）は読み上げられない。モーダルの中の操作の知らせは、モーダルの中に出す
// - 送信中は busy を真にする（閉じると、送った結果を見る所が無くなるため）
// - 中身から閉じるときに、書きかけの確かめと busy を通したいなら、useRequestClose（modalClose.ts）を使う。
//   閉じる代わりの動き（モーダルからモーダルへ移る、など）を渡すと、同じ道で、その動きを行う
export default function Modal({ title, onClose, size = 'narrow', guard, busy = false, describedBy, focusField = true, children }: Props) {
  const titleId = useId()
  const box = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLDivElement>(null)
  // 書きかけがあるときの、閉じる前の確かめ
  const [asking, setAsking] = useState(false)
  const keep = useRef(false)
  const cancelButton = useRef<HTMLButtonElement>(null)

  // 確かめの「書きかけを捨てて閉じる」で行う動き（閉じる。中身から渡されたときは、その動き）
  const pending = useRef<(() => void) | null>(null)
  const requestClose = (action?: () => void) => {
    if (busy) return
    if (guard?.()) {
      pending.current = action ?? null
      setAsking(true)
    } else (action ?? onClose)()
  }
  // 文書の keydown（下の effect）から、いまの値を読む
  const latest = useRef({ requestClose, asking })
  useLayoutEffect(() => {
    latest.current = { requestClose, asking }
  })

  // 最初の焦点の行き先は、開いたときの値だけを見る（後で替わっても、焦点は動かさない）
  const focusFieldAtOpen = useRef(focusField)
  // 開いたとき：#root を inert にし、焦点を中へ（最初の欄、無ければ閉じるボタン）。
  // 閉じたとき：inert を外し、開いたもの（無ければページの本文）へ焦点を戻す
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    const field = focusFieldAtOpen.current ? box.current?.querySelector<HTMLElement>('.modal-body :is(input, select, textarea):not(:disabled)') : null
    ;(field ?? closeButton.current?.querySelector<HTMLElement>('button'))?.focus()
    return () => {
      root?.removeAttribute('inert')
      if (opener?.isConnected) opener.focus()
      else focusFallback()
    }
  }, [])

  // 読み込み直し・タブを閉じるとき：書きかけがある間だけ、ブラウザの確かめを求める（beforeunload）。
  // guard は、持ち主の状態から作る関数なので、描くたびに、その時点の値を見る。書きかけが無くなった・閉じたら外す。
  // ブラウザの「戻る」は、ここでは守らない（設計書 5.14）
  const dirty = guard?.() ?? false
  const latestGuard = useRef(guard)
  useLayoutEffect(() => {
    latestGuard.current = guard
  })
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (latestGuard.current?.()) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // 確かめが出たら「書き続ける」へ、やめたら閉じるボタンへ焦点
  useEffect(() => {
    if (asking) cancelButton.current?.focus()
    else if (keep.current) closeButton.current?.querySelector<HTMLElement>('button')?.focus()
    keep.current = asking
  }, [asking])

  // Esc で閉じる（確かめが出ていれば、確かめだけを閉じる）。Tab は中で回す
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = box.current
      if (!el || e.defaultPrevented) return
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault()
        if (e.repeat) return
        if (latest.current.asking) setAsking(false)
        else latest.current.requestClose()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables(el)
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      const inside = active instanceof Node && el.contains(active)
      if (e.shiftKey && (!inside || active === first)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div className="modal-backdrop">
      <div ref={box} className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={describedBy}>
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <div ref={closeButton}>
            <IconButton icon={IconClose} label="閉じる" busy={busy} onClick={() => requestClose()} />
          </div>
        </div>
        <div className="modal-body">
          {asking && (
            <div className="confirm">
              <p>書きかけがあります。閉じますか</p>
              <div className="actions">
                {/* 確かめの間に送信が始まった（中の欄で Enter など）ら、送り終わるまで閉じない */}
                <button
                  type="button"
                  className="danger"
                  aria-disabled={busy ? true : undefined}
                  onClick={() => {
                    if (busy) return
                    const action = pending.current
                    pending.current = null
                    if (action) {
                      setAsking(false)
                      action()
                    } else onClose()
                  }}
                >
                  書きかけを捨てて閉じる
                </button>
                {/* 中の欄の「やめる」と、同じ名前を並べない */}
                <button type="button" ref={cancelButton} onClick={() => setAsking(false)}>
                  書き続ける
                </button>
              </div>
            </div>
          )}
          <ModalClose.Provider value={requestClose}>{children}</ModalClose.Provider>
        </div>
      </div>
    </div>,
    document.body,
  )
}
