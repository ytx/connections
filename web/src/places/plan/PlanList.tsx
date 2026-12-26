import { useId, type ReactNode } from 'react'
import IconButton from '../../ui/IconButton'
import { IconSelect } from '../../ui/icons'
import { FILTERED_EMPTY_TEXT } from '../families'
import { distanceText } from '../diagram/labels'
import { SHORT_TEXT } from './lengths'
import type { PlanSelection } from './Plan'
import type { ElsewhereLink, Plan, PlanLink, PlacedItem } from './planModel'

// 配置図と同じ内容の文字の一覧（図を見られない人、キーボードの人のため。左のパネルの「一覧」のタブ）。
// onSelect を渡すと、置いてあるものの行に「選ぶ」を出す（図でも選ばれ、「選択」のタブに切り替わる）。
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

function Section({ title, empty, emptyText = 'ありません', children }: { title: string; empty: boolean; emptyText?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="plan-list-section">
      <h3 id={id}>{title}</h3>
      {empty ? <p className="plan-list-empty">{emptyText}</p> : <ul aria-labelledby={id}>{children}</ul>}
    </section>
  )
}

export default function PlanList({ plan, onSelect }: { plan: Plan; onSelect?: (selection: PlanSelection) => void }) {
  const id = useId()
  if (plan.placed.length === 0) {
    return (
      <div className="plan-list">
        <p className="plan-list-empty">まだ何も置いていません</p>
      </div>
    )
  }
  // 種類で絞っていて線が無いときは、絞り込みのせいだと分かる文（結線図の一覧と同じ）
  const lineEmpty = plan.only === null ? 'ありません' : FILTERED_EMPTY_TEXT
  const titles = new Map(plan.placed.map((p) => [p.item.id, p.title]))
  const titleOf = (id: number) => titles.get(id) ?? '？'
  const linkText = (l: PlanLink) => `${titleOf(l.fromItemId)} — ${titleOf(l.toItemId)}：${cableText(l.label, l.length_cm)}、${distanceText(l.distance_cm)}`
  const elsewhereText = (e: ElsewhereLink) =>
    `${titleOf(e.itemId)} — ${e.otherTitle}（${e.otherRoomName ?? '置いていません'}）：${e.label ?? 'ケーブルをはさまない'}`
  return (
    <div className="plan-list">
      <Section title="置いてあるもの" empty={false}>
        {plan.placed.map((p) =>
          onSelect ? (
            <li key={p.item.id} className="plan-list-row">
              <span id={`${id}-${p.item.id}`}>{placedText(p)}</span>
              <IconButton icon={IconSelect} label={`${p.title}を選ぶ`} title="選ぶ" describedBy={`${id}-${p.item.id}`} onClick={() => onSelect({ type: 'item', id: p.item.id })} />
            </li>
          ) : (
            <li key={p.item.id}>{placedText(p)}</li>
          ),
        )}
      </Section>
      <Section title="ケーブル" empty={plan.links.length === 0} emptyText={lineEmpty}>
        {plan.links.map((l) => (
          <li key={l.key}>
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
      <Section title="別の部屋へ" empty={plan.elsewhere.length === 0} emptyText={lineEmpty}>
        {plan.elsewhere.map((e) => (
          <li key={e.key}>{elsewhereText(e)}</li>
        ))}
      </Section>
    </div>
  )
}
