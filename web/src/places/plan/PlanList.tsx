import { useId, type ReactNode } from 'react'
import { FILTERED_EMPTY_TEXT } from '../families'
import { distanceText } from '../diagram/labels'
import { SHORT_TEXT } from './lengths'
import type { PlanSelection } from './Plan'
import type { ElsewhereLink, Plan, PlanLink, PlacedItem } from './planModel'

// 配置図と同じ内容の文字の一覧（図を見られない人、キーボードの人のため。左のパネルの「一覧」のタブ）。
// onSelect を渡すと、置いてあるものの行の名前がボタンになる（押すと、図でも選ばれ、「詳細」に出る。もう一度押しても選んだまま）。
// 並びは、置いてあるもの（実物）→ ケーブル → 別の部屋へ（設計書 5.14 の「実物を先に」）。
// 位置は「左から 120 cm、奥から 80 cm」（部屋の左上が原点。上の辺を「奥」と呼ぶ）

// 位置の文（名前の後ろ）
function positionText(p: PlacedItem): string {
  const { item } = p
  const height = item.height_cm === null ? '高さの指定なし' : `床から ${item.height_cm} cm`
  const on = p.on ? `${p.on.name}の上` : '床'
  return `左から ${item.plan_x_cm} cm、奥から ${item.plan_y_cm} cm、${item.rotation} 度、${height}、${on}`
}

function placedText(p: PlacedItem): string {
  return `${p.title}：${positionText(p)}`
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

type Props = {
  plan: Plan
  onSelect?: (selection: PlanSelection) => void
  // 選んでいるもの（その行に aria-current="true" と印）
  selected?: PlanSelection | null
}

// 名前を押して選ぶ行。名前は「…」で切り（title に全文）、位置の文は、その下に折り返して出す（ボタンの説明）
function SelectRow({ title, detail, detailId, current, onClick }: { title: string; detail: string; detailId: string; current: boolean; onClick: () => void }) {
  return (
    <li className={current ? 'plan-list-row is-current' : 'plan-list-row'}>
      <button type="button" className="list-select" aria-label={title} aria-describedby={detailId} aria-current={current ? 'true' : undefined} title={title} onClick={onClick}>
        <span className="list-text">
          <span className="list-name">{title}</span>
          <span className="small" id={detailId}>
            {detail}
          </span>
        </span>
      </button>
    </li>
  )
}

export default function PlanList({ plan, onSelect, selected = null }: Props) {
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
            <SelectRow
              key={p.item.id}
              title={p.title}
              detail={positionText(p)}
              detailId={`${id}-${p.item.id}`}
              current={selected?.type === 'item' && selected.id === p.item.id}
              onClick={() => onSelect({ type: 'item', id: p.item.id })}
            />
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
