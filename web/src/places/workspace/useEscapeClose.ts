import { useRef, useState, type KeyboardEvent } from 'react'

// 詳細の中で、ボタンで開く欄（ケーブルを選ぶ欄、挿し直す欄など）の開閉。欄の中で Esc を押したら、欄だけを閉じ、
// 焦点を、開いたボタンへ戻す。Esc は preventDefault する（図の画面の、選ぶのをやめる Esc。
// useEscapeDeselect は、preventDefault された Esc を見ない）。
// 使い方：開くボタンに ref={opener}、aria-expanded={open}。欄を包む要素に onKeyDown={onKeyDown}。
// 開くボタンが 1 つでないとき（線の両端の「挿し直す」）は、returnTo で、焦点を戻すボタンを返す（opener より先に使う）。
// 「やめる」や、送り終えたときは close（Esc と同じく、閉じて焦点を戻す）
export function useEscapeClose<T extends HTMLElement = HTMLButtonElement>(returnTo?: () => HTMLElement | null) {
  const [open, setOpen] = useState(false)
  const opener = useRef<T>(null)
  const close = () => {
    setOpen(false)
    ;(returnTo?.() ?? opener.current)?.focus()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.defaultPrevented) return
    e.preventDefault()
    close()
  }
  return { open, setOpen, opener, onKeyDown, close }
}
