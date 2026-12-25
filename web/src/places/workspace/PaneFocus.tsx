import type { ReactNode, RefObject } from 'react'

// 選んだものの欄を包み、欄の中にフォーカスがあるかを focusedRef に覚える（useSelection の paneFocusedRef）。
// 欄が消えたとき（消した、外した、ほかの画面で消された）に、フォーカスの行き先を決めるため
export default function PaneFocus({ focusedRef, children }: { focusedRef: RefObject<boolean>; children: ReactNode }) {
  return (
    <div
      onFocus={() => (focusedRef.current = true)}
      onBlur={(e) => {
        // 外へ移ったときだけ。欄が消えて外れたとき（移る先が無い）は、覚えたままにする
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) focusedRef.current = false
      }}
    >
      {children}
    </div>
  )
}
