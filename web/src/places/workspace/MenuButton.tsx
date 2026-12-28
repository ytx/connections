import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'

// 矢印のキーで移る先。既定は、欄の中のリンクと、押せるボタン。menu では、項目（押せない項目も含む。説明を読めるように）
function itemsOf(popup: HTMLElement | null, menu: boolean): HTMLElement[] {
  const selector = menu ? '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]' : 'a[href], button:not([disabled])'
  return [...(popup?.querySelectorAll<HTMLElement>(selector) ?? [])]
}

type Props = {
  // 外側と、開いた欄の class
  className: string
  popupClassName: string
  // ボタンの名前（見える文と違う名前にするとき）と、ボタンの中身
  buttonLabel?: string
  button: ReactNode
  // ボタンに印を付ける（data-active="true"。種類で絞っている、など。見た目は CSS）
  buttonActive?: boolean
  // ボタンの説明（title。アイコンだけのボタンのとき）
  buttonTitle?: string
  // ボタンの読み上げの説明（aria-describedby。説明の要素の id）
  buttonDescribedBy?: string
  // 真なら、開いた欄は ARIA の menu（中身が role="menu" と menuitem・menuitemradio を描く）。
  // ボタンに aria-haspopup="menu"。開くと最初の項目へ焦点。矢印のキーは項目（押せない項目も含む）を移り、Home・End で端へ
  menu?: boolean
  // 開いた欄の中身。close は、項目を選んだときに呼ぶ（閉じて、フォーカスをボタンへ戻す）
  children: (close: () => void) => ReactNode
}

// 帯のメニュー（☰、図・部屋のメニュー、絞り込み）の開閉。押して開く。外を押す、外へフォーカスが移る、Esc で閉じる
// （Esc と、項目を選んで閉じたときは、ボタンへフォーカスを戻す。外を押したときは戻さない）。開いている間は、↑↓ か Tab で、欄の中のリンクとボタンを移る（端では反対の端へ）。
// 既定は ARIA の menu ではなく、開閉のボタンと、その直後の欄（中身はリンクやボタンのまま）。だから aria-haspopup は付けない。
// menu のとき（帯のメニュー（☰））だけ、ARIA の menu として振る舞う。
// aria-controls は、欄があるとき（開いているとき）だけ付ける
export default function MenuButton({ className, popupClassName, buttonLabel, button, buttonActive, buttonTitle, buttonDescribedBy, menu = false, children }: Props) {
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

  // menu は、開いたら最初の項目へ焦点
  useEffect(() => {
    if (open && menu) itemsOf(popup.current, menu)[0]?.focus()
  }, [open, menu])

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return
    if (e.key === 'Escape') {
      // メニューだけを閉じる（図の画面の、選ぶのをやめる Esc。useEscapeDeselect は、preventDefault された Esc を見ない）
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      buttonEl?.focus()
      return
    }
    const ends = menu && (e.key === 'Home' || e.key === 'End')
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && !ends) return
    const items = itemsOf(popup.current, menu)
    if (items.length === 0) return
    e.preventDefault()
    if (ends) {
      items[e.key === 'Home' ? 0 : items.length - 1].focus()
      return
    }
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
        title={buttonTitle}
        aria-describedby={buttonDescribedBy}
        aria-haspopup={menu ? 'menu' : undefined}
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
