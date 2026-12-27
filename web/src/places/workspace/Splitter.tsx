import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp } from './useResize'

type Props = {
  // vertical は左右に引く（縦の線。パネルの幅）、horizontal は上下に引く（横の線。段の分け方）
  orientation: 'vertical' | 'horizontal'
  // 読み上げの名前
  label: string
  // いまの値と範囲（値の単位は、使う側が決める。幅は px、分け方は割合）
  value: number
  min: number
  max: number
  // 矢印キー 1 回で動く px
  step: number
  // 値の 1 単位あたりの px（押したときに測る。幅は 1、割合は段の高さ）。省くと 1。0 以下のときは、動かさない
  pxPerUnit?: () => number
  // 読み上げに伝える値の倍率（割合を百分率の整数で伝えるときは 100）。省くと 1
  ariaFactor?: number
  // 新しい値（範囲に収めた値）
  onChange: (next: number) => void
  // 2 回続けて押したとき（最初の値に戻す）
  onReset: () => void
}

// 引いている間の、始めの位置と値
type Drag = { pointerId: number; start: number; from: number; scale: number }

// 境目（設計書 5.14「境目のドラッグ」）。引く、矢印キー（縦の線は ← →、横の線は ↑ ↓）、Home・End で端、2 回続けて押すと最初の値。
// 引いている間は、ポインタを捕まえる（図の上へ出ても続く）
export default function Splitter({ orientation, label, value, min, max, step, pxPerUnit, ariaFactor = 1, onChange, onReset }: Props) {
  const drag = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState(false)
  const vertical = orientation === 'vertical'
  const scale = () => pxPerUnit?.() ?? 1
  const pos = (e: PointerEvent) => (vertical ? e.clientX : e.clientY)

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const s = scale()
    if (!(s > 0)) return
    e.preventDefault()
    e.currentTarget.focus()
    // jsdom には無い
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { pointerId: e.pointerId, start: pos(e), from: value, scale: s }
    setDragging(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    onChange(clamp(d.from + (pos(e) - d.start) / d.scale, min, max))
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    drag.current = null
    setDragging(false)
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const s = scale()
    if (!(s > 0)) return
    const by = step / s
    const keys: Record<string, number> = vertical
      ? { ArrowRight: value + by, ArrowLeft: value - by, Home: min, End: max }
      : { ArrowDown: value + by, ArrowUp: value - by, Home: min, End: max }
    const next = keys[e.key]
    if (next === undefined) return
    e.preventDefault()
    onChange(clamp(next, min, max))
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value * ariaFactor)}
      aria-valuemin={Math.round(min * ariaFactor)}
      aria-valuemax={Math.round(max * ariaFactor)}
      className={`splitter splitter-${orientation}`}
      data-dragging={dragging ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
    />
  )
}
