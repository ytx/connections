import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { End } from '../types'
import type { Box, Line } from './model'
import type { LineEnd } from './useConnecting'

type Props = {
  line: Line
  // 動かす端（線の from か to）
  end: LineEnd
  // この図の箱（種類で絞った後のもの。並びの順に出す）
  boxes: Box[]
  busy: boolean
  onSubmit: (to: End) => void
  onCancel: () => void
}

// 線の片方の端を、別の端子へ挿し直す欄（詳細の、両端の文の横の「挿し直す」で開く。図の上で端を掴む操作の代わり）。
// 選べるのは、この図の、空いている端子（形やオス・メスが合わなくても挿せる。サーバは警告を返す）。
// 直接の線では、残る側と同じ実物の端子は入れない（サーバも 422）。ケーブルの線は、残る側がケーブルなので当たらない。
// Esc は、欄だけを閉じる（preventDefault して、選ぶのをやめる Esc に渡さない）
export default function ReplugForm({ line, end, boxes, busy, onSubmit, onCancel }: Props) {
  const id = useId()
  const [value, setValue] = useState('')
  const select = useRef<HTMLSelectElement>(null)
  const stay = line[end === 'from' ? 'to' : 'from']
  const options = boxes
    .filter((b) => line.cableItemId !== null || b.itemId !== stay.item_id)
    .flatMap((b) =>
      b.ports
        .filter((p) => p.connectionId === null)
        .map((p) => ({ key: `${b.itemId}/${p.portId}`, to: { item_id: b.itemId, port_id: p.portId }, label: `${b.title} — ${p.label}` })),
    )
  const chosen = options.find((o) => o.key === value)

  // 開いたら、選ぶ欄へ
  useEffect(() => {
    select.current?.focus()
  }, [])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.defaultPrevented) return
    e.preventDefault()
    onCancel()
  }

  return (
    <div className="replug" onKeyDown={onKeyDown}>
      {options.length === 0 ? (
        <p>空いている端子がありません</p>
      ) : (
        <div className="field">
          <label htmlFor={`${id}-to`}>挿し直す先</label>
          <select id={`${id}-to`} ref={select} value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">選んでください</option>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="actions">
        {options.length > 0 && (
          <button
            type="button"
            aria-disabled={busy || chosen === undefined}
            onClick={() => {
              if (!busy && chosen) onSubmit(chosen.to)
            }}
          >
            挿し直す
          </button>
        )}
        <button type="button" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  )
}
