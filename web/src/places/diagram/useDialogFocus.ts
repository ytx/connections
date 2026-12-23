import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'

// ダイアログ（画面の中に開く欄）のフォーカスの扱い。
// 開いたら、first（無ければ欄そのもの）へ。閉じたら、開く前にフォーカスがあった所へ戻す（無くなっていれば fallback へ）。
// Esc でやめる（送っている最中は、やめない）
export function useDialogFocus<F extends HTMLElement>(
  onCancel: () => void,
  busy: boolean,
  fallback?: RefObject<HTMLElement | null>,
) {
  const container = useRef<HTMLElement | null>(null)
  const first = useRef<F | null>(null)
  // 開く前のフォーカス。最初に描くときに覚える（effect では、もう欄の中へ移っていることがある）
  const [before] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  const fallbackRef = useRef(fallback)
  useEffect(() => {
    const node = container.current
    // 戻す先の候補（RefObject）。中身は、閉じるときに読む（そのときに描いてある要素）
    const fallbackTarget = fallbackRef.current
    ;(first.current ?? node)?.focus()
    return () => {
      // 閉じた欄が DOM から外れてから戻す。外れていなければ、閉じていない（開発時の StrictMode の、試しの外し）
      queueMicrotask(() => {
        if (node?.isConnected) return
        const target = before && before !== document.body && before.isConnected ? before : fallbackTarget?.current
        target?.focus()
      })
    }
  }, [before])
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || busy) return
    e.stopPropagation()
    onCancel()
  }
  return { container, first, onKeyDown }
}
