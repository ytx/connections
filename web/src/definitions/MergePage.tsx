import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiFailure } from '../api/client'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { afterSave, definitionKeys, getDefinition, getDiff, idFromParam, mergeDefinition } from './api'
import { DefinitionNotFound } from './DefinitionPage'
import { formatCm, genderLabel, kindLabel, titleOf } from './format'
import { emptySelection, fieldLabel, selectAll, toggle, toMergeBody, type Group, type Selection } from './merge'
import { shapeLabel } from './portShapes'
import { KINDS, type Kind, type MergeBody, type Port } from './types'

// 「差分を読み込み直す」を出す誤り（差分を見た後に、どちらかが変わった）
const RELOAD_CODES = new Set(['OTHER_CHANGED', 'VERSION_CONFLICT', 'VALIDATION'])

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
  ['standard', '規格'],
] as const

// ポートの 4 つの属性。changed に入っている属性は強調する
function PortAttrs({ port, changed = [] }: { port: Port; changed?: readonly string[] }) {
  const text = (key: (typeof PORT_ATTRS)[number][0]) =>
    key === 'shape' ? shapeLabel(port.shape) : key === 'gender' ? genderLabel(port.gender) : port[key] || '—'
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

// 1 行。チェックボックスのラベルは、欄の名前かポートの表示名
function Row(props: { label: string; checked: boolean; disabled?: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <li className="merge-row">
      <label className="merge-check">
        <input type="checkbox" checked={props.checked} disabled={props.disabled} onChange={props.onToggle} />
        <span>{props.label}</span>
      </label>
      {props.children}
    </li>
  )
}

// 差分の画面（/definitions/:id/merge?other=<相手の id>）。自分か相手が変わったら作り直す
export default function MergePage() {
  const raw = useParams().id
  const other = useSearchParams()[0].get('other') ?? undefined
  return <Merge key={`${raw}:${other}`} id={idFromParam(raw)} otherId={idFromParam(other)} />
}

function Merge({ id, otherId }: { id: number | null; otherId: number | null }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const ready = id !== null && otherId !== null
  // 自分の定義（名前と、取り込み元の更新の印のため）
  const detail = useQuery({
    queryKey: definitionKeys.detail(id ?? 0),
    queryFn: () => getDefinition(id ?? 0),
    enabled: ready,
  })
  // 差分は、選んでいる間に変わらないよう、裏では取り直さない。「差分を読み込み直す」でだけ取り直す
  const diff = useQuery({
    queryKey: definitionKeys.diff(id ?? 0, otherId ?? 0),
    queryFn: () => getDiff(id ?? 0, otherId ?? 0),
    enabled: ready,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const [selection, setSelection] = useState<Selection>(emptySelection)
  const merge = useMutation({
    mutationFn: (body: MergeBody) => mergeDefinition(id ?? 0, body),
    onSuccess: (saved) => {
      // 先に自分の定義の表示へ移ってから、関係する問い合わせ（一覧の更新の印、探す、写しの元）を取り直す
      navigate(`/definitions/${saved.id}`)
      void afterSave(client, saved)
    },
  })
  // 送っている最中は、もう 1 回は送らない
  const send = (body: MergeBody) => {
    if (!merge.isPending) merge.mutate(body)
  }
  const reload = () => {
    merge.reset()
    setSelection(emptySelection())
    void detail.refetch()
    void diff.refetch()
  }

  if (id === null) return <DefinitionNotFound />
  if (otherId === null) {
    return (
      <section>
        <h1>取り込む</h1>
        <p>相手の定義が、指定されていません</p>
        <p>
          <Link to="/definitions">定義の一覧へ</Link>
        </p>
      </section>
    )
  }
  // ほかの人の定義には取り込めない。表示へ移す
  if (detail.data && !detail.data.mine) return <Navigate to={`/definitions/${detail.data.id}`} replace />
  const loadError = detail.error ?? diff.error
  if (loadError) {
    const code = codeOf(loadError)
    if (code === 'NOT_FOUND') return <DefinitionNotFound />
    if (code === 'UNAUTHENTICATED') return null
    return (
      <div role="alert" className="error">
        <p>{messageFor(code)}</p>
        <button type="button" onClick={reload} disabled={detail.isFetching || diff.isFetching}>
          やり直す
        </button>
      </div>
    )
  }
  if (!detail.data || !diff.data) return <p>読み込み中…</p>

  const mine = detail.data
  const r = diff.data
  const { fields, ports } = r.diff
  const has = (group: Group, key: string) => selection[group].includes(key)
  const flip = (group: Group, key: string) => () => setSelection((s) => toggle(s, group, key))
  const code = merge.error ? codeOf(merge.error) : null
  // 422 のときは、欄ごとの理由（ポートが多すぎる、など）も並べる
  const fieldMessages =
    merge.error instanceof ApiFailure && code === 'VALIDATION' ? Object.entries(merge.error.error.fields) : []
  const canConfirm = r.is_source && mine.source?.has_update === true
  const noMatch = r.diff.matched === 0 && ports.added.length > 0 && ports.missing.length > 0

  return (
    <article className="merge">
      <h1>取り込む</h1>
      <dl className="merge-names">
        <div>
          <dt>自分の定義</dt>
          <dd>
            <Link to={`/definitions/${mine.id}`}>{titleOf(mine)}</Link>
          </dd>
        </div>
        <div>
          <dt>相手の定義</dt>
          <dd>
            <Link to={`/definitions/${r.other.id}`}>{titleOf(r.other)}</Link>
          </dd>
        </div>
      </dl>

      {code && code !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(code)}</p>
          {fieldMessages.map(([key, message]) => (
            <p key={key}>{message}</p>
          ))}
          {RELOAD_CODES.has(code) && (
            <button type="button" onClick={reload} disabled={diff.isFetching}>
              差分を読み込み直す
            </button>
          )}
        </div>
      )}

      {r.diff.empty ? (
        <div className="empty">
          <p>違いは、ありません</p>
          {canConfirm && (
            <div className="actions">
              <button
                type="button"
                className="primary"
                onClick={() => send(toMergeBody(r, emptySelection()))}
                disabled={merge.isPending}
              >
                確認済みにする
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {noMatch && (
            <p className="notice">
              ポートの対応が取れません。別の製品の定義かもしれません。ポートは、すべて『相手にだけあるポート』と『自分にだけあるポート』として出ます
            </p>
          )}
          <div className="actions">
            <button type="button" onClick={() => setSelection(selectAll(r.diff))}>
              すべて選ぶ
            </button>
            <button type="button" onClick={() => setSelection(emptySelection())}>
              すべて外す
            </button>
          </div>

          {fields.length > 0 && (
            <Section title="項目の違い">
              {fields.map((f) => (
                <Row key={f.field} label={fieldLabel(f.field)} checked={has('fields', f.field)} onToggle={flip('fields', f.field)}>
                  <Sides mine={fieldValue(f.field, f.mine)} other={fieldValue(f.field, f.other)} />
                </Row>
              ))}
            </Section>
          )}
          {ports.added.length > 0 && (
            <Section title="相手にだけあるポート" note="選ぶと、自分の定義に足されます">
              {ports.added.map((p) => (
                <Row key={p.port_key} label={p.label} checked={has('add_ports', p.port_key)} onToggle={flip('add_ports', p.port_key)}>
                  <PortAttrs port={p} />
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
                    label={c.mine.label}
                    checked={has('update_ports', c.port_key)}
                    onToggle={flip('update_ports', c.port_key)}
                  >
                    <Sides mine={<PortAttrs port={c.mine} changed={differs} />} other={<PortAttrs port={c.other} changed={differs} />} />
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
                  label={m.port.label}
                  checked={has('remove_ports', m.port.port_key)}
                  disabled={m.in_use}
                  onToggle={flip('remove_ports', m.port.port_key)}
                >
                  <PortAttrs port={m.port} />
                  {m.in_use && <p className="small">結線で使っています</p>}
                </Row>
              ))}
            </Section>
          )}

          <div className="actions">
            <button type="button" className="primary" onClick={() => send(toMergeBody(r, selection))} disabled={merge.isPending}>
              選んだものを取り込む
            </button>
          </div>
        </>
      )}
      <p>
        <Link to={`/definitions/${mine.id}`}>やめる</Link>
      </p>
    </article>
  )
}
