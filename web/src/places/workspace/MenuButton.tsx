import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'

type Props = {
  // 外側と、開いた欄の class
  className: string
  popupClassName: string
  // ボタンの名前（見える文と違う名前にするとき）と、ボタンの中身
  buttonLabel?: string
  button: ReactNode
  // ボタンに印を付ける（data-active="true"。種類で絞っている、など。見た目は CSS）
  buttonActive?: boolean
  // 開いた欄の中身。close は、項目を選んだときに呼ぶ（閉じて、フォーカスをボタンへ戻す）
  children: (close: () => void) => ReactNode
}

// 帯のメニュー（全体のメニュー、部屋のメニュー）の開閉。押して開く。外を押す、外へフォーカスが移る、Esc で閉じる
// （Esc と、項目を選んで閉じたときは、ボタンへフォーカスを戻す。外を押したときは戻さない）。開いている間は、↑↓ か Tab で、欄の中のリンクとボタンを移る（端では反対の端へ）。
// ARIA の menu ではなく、開閉のボタンと、その直後の欄（中身はリンクやボタンのまま）。だから aria-haspopup は付けない。
// aria-controls は、欄があるとき（開いているとき）だけ付ける
export default function MenuButton({ className, popupClassName, buttonLabel, button, buttonActive, children }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  // ボタンの要素（close は描画の中で子へ渡すので、ref ではなく state で持つ）
  const [buttonEl, setButtonEl] = useState<HTMLButtonElement | null>(null)
  const popup = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
      buttonEl?.focus()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...(popup.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])]
    if (items.length === 0) return
    e.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLElement)
    const step = e.key === 'ArrowDown' ? 1 : -1
    const next = at === -1 ? (step === 1 ? 0 : items.length - 1) : (at + step + items.length) % items.length
    items[next].focus()
  }
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
  }
  // 選んだ先でボタンが作り直されるとき（図や部屋を切り替える、など）は、戻したフォーカスも一緒に消える
  const close = () => {
    setOpen(false)
    buttonEl?.focus()
  }

  return (
    <div className={className} ref={root} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={setButtonEl}
        type="button"
        aria-label={buttonLabel}
        data-active={buttonActive ? 'true' : undefined}
        aria-expanded={open}
        aria-controls={open ? `${id}-popup` : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {button}
      </button>
      {open && (
        <div id={`${id}-popup`} ref={popup} className={popupClassName}>
          {children(close)}
        </div>
      )}
    </div>
  )
}
