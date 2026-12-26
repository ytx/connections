import { useId, type ReactNode } from 'react'
import { directionWord } from './directionWords'
import { formatCm, genderLabel, kindLabel } from './format'
import { diffPortNamer, fieldLabel, type Group, type Selection } from './merge'
import { shapeLabel } from './portShapes'
import { KINDS, type Diff, type Kind, type Port } from './types'

// 差分の画面の、差分の節（項目の違いと、ポートの 3 つの節）

function fieldValue(field: string, v: string | number | null): string {
  if (v === null || v === '') return '—'
  if (field === 'kind' && (KINDS as readonly string[]).includes(String(v))) return kindLabel(v as Kind)
  if (field.endsWith('_cm')) return typeof v === 'number' ? formatCm(v) : `${v} cm`
  return String(v)
}

const PORT_ATTRS = [
  ['label', '表示名'],
  ['shape', '形'],
  ['gender', 'オスとメス'],
  ['direction', '向き'],
  ['standard', '規格'],
] as const

// ポートの属性の表示。表示名は name（名前の無いポートは、作った名前）。向きは形に合った言葉で、指定なしは「—」
function attrText(port: Port, name: string, key: (typeof PORT_ATTRS)[number][0]): string {
  switch (key) {
    case 'label':
      return name || '—'
    case 'shape':
      return shapeLabel(port.shape)
    case 'gender':
      return genderLabel(port.gender)
    case 'direction':
      return port.direction === 'none' ? '—' : directionWord(port.shape, port.direction)
    default:
      return port[key] || '—'
  }
}

// ポートの 5 つの属性。changed に入っている属性は強調する
function PortAttrs({ port, name, changed = [] }: { port: Port; name: string; changed?: readonly string[] }) {
  const text = (key: (typeof PORT_ATTRS)[number][0]) => attrText(port, name, key)
  return (
    <dl className="port-attrs">
      {PORT_ATTRS.map(([key, label]) => (
        <div key={key} className={changed.includes(key) ? 'changed' : undefined}>
          <dt>{label}</dt>
          <dd>{changed.includes(key) ? <strong>{text(key)}</strong> : text(key)}</dd>
        </div>
      ))}
    </dl>
  )
}

// 自分の値と相手の値。狭い幅では縦に積む
function Sides({ mine, other }: { mine: ReactNode; other: ReactNode }) {
  return (
    <div className="merge-sides">
      <div className="side side-mine">
        <span className="side-label">自分</span>
        <div className="side-value">{mine}</div>
      </div>
      <div className="side side-other">
        <span className="side-label">相手</span>
        <div className="side-value">{other}</div>
      </div>
    </div>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section className="merge-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {note && <p className="small">{note}</p>}
      <ul className="merge-rows">{children}</ul>
    </section>
  )
}

// 1 行。チェックボックスのラベルは、欄の名前かポートの表示名。
// note があれば、行の下に出し、チェックボックスの説明（aria-describedby）として結び付ける
function Row(props: {
  label: string
  checked: boolean
  disabled?: boolean
  note?: string
  onToggle: () => void
  children: ReactNode
}) {
  const noteId = useId()
  return (
    <li className="merge-row">
      <label className="merge-check">
        <input
          type="checkbox"
          checked={props.checked}
          disabled={props.disabled}
          onChange={props.onToggle}
          aria-describedby={props.note ? noteId : undefined}
        />
        <span>{props.label}</span>
      </label>
      {props.children}
      {props.note && (
        <p id={noteId} className="small">
          {props.note}
        </p>
      )}
    </li>
  )
}

type Props = {
  diff: Diff
  // 自分の定義の全部のポート（名前の無いポートの名前を、自分の並びの中で作るため）
  minePorts: readonly Port[]
  selection: Selection
  // true の間は、どのチェックボックスも押せない（差分の取り直しの間）
  disabled: boolean
  onToggle: (group: Group, key: string) => void
}

export default function MergeSections({ diff, minePorts, selection, disabled, onToggle }: Props) {
  const { fields, ports } = diff
  const nameOf = diffPortNamer(minePorts)
  const has = (group: Group, key: string) => selection[group].includes(key)
  const flip = (group: Group, key: string) => () => onToggle(group, key)
  return (
    <>
      {fields.length > 0 && (
        <Section title="項目の違い">
          {fields.map((f) => (
            <Row
              key={f.field}
              label={fieldLabel(f.field)}
              checked={has('fields', f.field)}
              disabled={disabled}
              onToggle={flip('fields', f.field)}
            >
              <Sides mine={fieldValue(f.field, f.mine)} other={fieldValue(f.field, f.other)} />
            </Row>
          ))}
        </Section>
      )}
      {ports.added.length > 0 && (
        <Section title="相手にだけあるポート" note="選ぶと、自分の定義に足されます">
          {ports.added.map((p) => (
            <Row
              key={p.port_key}
              label={nameOf.other(p)}
              checked={has('add_ports', p.port_key)}
              disabled={disabled}
              onToggle={flip('add_ports', p.port_key)}
            >
              <PortAttrs port={p} name={nameOf.other(p)} />
            </Row>
          ))}
        </Section>
      )}
      {ports.changed.length > 0 && (
        <Section title="違いのあるポート" note="選ぶと、自分のポートが相手のとおりになります">
          {ports.changed.map((c) => {
            const differs = PORT_ATTRS.map(([k]) => k).filter((k) => c.mine[k] !== c.other[k])
            return (
              <Row
                key={c.port_key}
                label={nameOf.mine(c.mine)}
                checked={has('update_ports', c.port_key)}
                disabled={disabled}
                onToggle={flip('update_ports', c.port_key)}
              >
                <Sides
                  mine={<PortAttrs port={c.mine} name={nameOf.mine(c.mine)} changed={differs} />}
                  other={<PortAttrs port={c.other} name={nameOf.other(c.other)} changed={differs} />}
                />
              </Row>
            )
          })}
        </Section>
      )}
      {ports.missing.length > 0 && (
        <Section title="自分にだけあるポート" note="選ぶと、自分の定義から消えます">
          {ports.missing.map((m) => (
            <Row
              key={m.port.port_key}
              label={nameOf.mine(m.port)}
              checked={has('remove_ports', m.port.port_key)}
              disabled={disabled || m.in_use}
              note={m.in_use ? '結線で使っています' : undefined}
              onToggle={flip('remove_ports', m.port.port_key)}
            >
              <PortAttrs port={m.port} name={nameOf.mine(m.port)} />
            </Row>
          ))}
        </Section>
      )}
    </>
  )
}
