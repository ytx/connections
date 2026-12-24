import { useId, type ReactNode } from 'react'
import { distanceText } from '../diagram/labels'
import { SHORT_TEXT } from './lengths'
import type { ElsewhereLink, Plan, PlanLink, PlacedItem } from './planModel'

// 配置図の下の、同じ内容の文字の一覧（図を見られない人、キーボードの人のため）。
// 位置は「左から 120 cm、奥から 80 cm」（部屋の左上が原点。上の辺を「奥」と呼ぶ）

function placedText(p: PlacedItem): string {
  const { item } = p
  const height = item.height_cm === null ? '高さの指定なし' : `床から ${item.height_cm} cm`
  const on = p.on ? `${p.on.name}の上` : '床'
  return `${p.title}：左から ${item.plan_x_cm} cm、奥から ${item.plan_y_cm} cm、${item.rotation} 度、${height}、${on}`
}

// ケーブルの部分。長さの分からないケーブルは「長さの指定なし」を足す
function cableText(label: string | null, length_cm: number | null): string {
  if (label === null) return 'ケーブルをはさまない'
  return length_cm === null ? `${label}、長さの指定なし` : label
}

function Section({ title, empty, children }: { title: string; empty: boolean; children: ReactNode }) {
  const id = useId()
  return (
    <section className="plan-list-section">
      <h3 id={id}>{title}</h3>
      {empty ? <p className="plan-list-empty">ありません</p> : <ul aria-labelledby={id}>{children}</ul>}
    </section>
  )
}

export default function PlanList({ plan }: { plan: Plan }) {
  if (plan.placed.length === 0) {
    return (
      <div className="plan-list">
        <p className="plan-list-empty">まだ何も置いていません</p>
      </div>
    )
  }
  const titles = new Map(plan.placed.map((p) => [p.item.id, p.title]))
  const titleOf = (id: number) => titles.get(id) ?? '？'
  const linkText = (l: PlanLink) => `${titleOf(l.fromItemId)} — ${titleOf(l.toItemId)}：${cableText(l.label, l.length_cm)}、${distanceText(l.distance_cm)}`
  const elsewhereText = (e: ElsewhereLink) =>
    `${titleOf(e.itemId)} — ${e.otherTitle}（${e.otherRoomName ?? '置いていません'}）：${e.label ?? 'ケーブルをはさまない'}`
  return (
    <div className="plan-list">
      <Section title="置いてあるもの" empty={false}>
        {plan.placed.map((p) => (
          <li key={p.item.id}>{placedText(p)}</li>
        ))}
      </Section>
      <Section title="ケーブル" empty={plan.links.length === 0}>
        {plan.links.map((l) => (
          <li key={l.key} className={l.short ? 'plan-list-short' : undefined}>
            {linkText(l)}
            {l.short && (
              <>
                。<span aria-hidden="true">⚠ </span>
                <strong className="line-warning">{SHORT_TEXT}</strong>
              </>
            )}
          </li>
        ))}
      </Section>
      <Section title="別の部屋へ" empty={plan.elsewhere.length === 0}>
        {plan.elsewhere.map((e) => (
          <li key={e.key}>{elsewhereText(e)}</li>
        ))}
      </Section>
    </div>
  )
}
