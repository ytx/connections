import { useRef, useState, type KeyboardEvent } from 'react'

// 詳細の中で、ボタンで開く欄（ケーブルを選ぶ欄など）の開閉。欄の中で Esc を押したら、欄だけを閉じ、
// 焦点を、開いたボタン（opener）へ戻す。Esc は preventDefault する（図の画面の、選ぶのをやめる Esc。
// useEscapeDeselect は、preventDefault された Esc を見ない）。
// 使い方：開くボタンに ref={opener}、aria-expanded={open}。欄を包む要素に onKeyDown={onKeyDown}
export function useEscapeClose<T extends HTMLElement = HTMLButtonElement>() {
  const [open, setOpen] = useState(false)
  const opener = useRef<T>(null)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.defaultPrevented) return
    e.preventDefault()
    setOpen(false)
    opener.current?.focus()
  }
  return { open, setOpen, opener, onKeyDown }
}
