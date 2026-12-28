import { useEffect, useId, useMemo, useRef } from 'react'
import type { Furniture } from '../types'

type Props = {
  // この部屋の家具
  furniture: Furniture[]
  // 選んでいる家具（その行に印）。無ければ null
  selectedId: number | null
  // 名前を押した
  onSelect: (id: number) => void
}

// 配置図の「一覧」の、実物の表の下の「家具」の表（設計書 5.18）。行は、名前（押すと選ぶ）と、大きさ「幅 × 奥行き cm」。
// 並びは名前の順。見た目は、実物の一覧（ItemList）の行と揃える。選んでいる行が変わったら、その行を見える所へ寄せる
export default function FurnitureList({ furniture, selectedId, onSelect }: Props) {
  const id = useId()
  const listRef = useRef<HTMLUListElement>(null)
  const sorted = useMemo(() => [...furniture].sort((a, b) => a.name.localeCompare(b.name, 'ja') || a.id - b.id), [furniture])

  // 選んでいる行を、見える所へ（見えていれば動かさない）。図の上で選んだときに、一覧の中で迷わないように
  useEffect(() => {
    if (selectedId === null) return
    listRef.current?.querySelector<HTMLElement>(`li[data-furniture-id="${selectedId}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId])

  return (
    <section className="item-list furniture-list" aria-labelledby={`${id}-title`}>
      <div className="item-list-head">
        <h2 id={`${id}-title`}>家具</h2>
      </div>
      {sorted.length === 0 ? (
        <div className="item-list-empty">
          <p className="small">家具は、まだありません</p>
        </div>
      ) : (
        <ul className="list-rows" ref={listRef}>
          {sorted.map((f) => {
            const current = f.id === selectedId
            return (
              <li key={f.id} className={current ? 'is-current' : undefined} data-furniture-id={f.id}>
                <button type="button" className="list-select" title={f.name} aria-current={current ? 'true' : undefined} onClick={() => onSelect(f.id)}>
                  <span className="list-text">
                    <span className="list-name">{f.name}</span>
                  </span>
                </button>{' '}
                <span className="small furniture-size">
                  {f.width_cm} × {f.depth_cm} cm
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
