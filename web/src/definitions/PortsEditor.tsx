import { useEffect, useId, useRef } from 'react'
import { IconAdd, IconDelete, IconDown, IconUp } from '../ui/icons'
import { directionWord } from './directionWords'
import { duplicatePort, movePort, newPort, removePort, rowErrorKey, type FieldErrors, type PortRow } from './form'
import { portNames } from './portNames'
import { PORT_SHAPES } from './portShapes'
import { STANDARDS } from './standards'
import { DIRECTIONS } from './types'

type Props = {
  ports: PortRow[]
  errors: FieldErrors
  onChange: (ports: PortRow[]) => void
}

const FIELDS = ['label', 'shape', 'gender', 'direction', 'standard'] as const
type Field = (typeof FIELDS)[number]

const LABEL_HELP = '空なら、形と向きから名前を作ります'
const DIRECTION_HELP =
  '映像や音声のように、流れる向きが決まっている端子で選びます。USB は、ホスト（PC の側）かデバイス（つなぐ機器の側）かが決まっていれば選びます。LAN のように決まらないものは、指定なしのままで構いません'

// ポートの一覧の編集。行ごとに、表示名、形、オスとメス、向き、規格と、上へ・下へ・複製・消す
export default function PortsEditor({ ports, errors, onChange }: Props) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  // 操作の後にフォーカスを移す先（data-focus の値）。描き終えてから移す
  const focusNext = useRef<string | null>(null)

  useEffect(() => {
    const target = focusNext.current
    if (target === null) return
    focusNext.current = null
    root.current?.querySelector<HTMLElement>(`[data-focus="${target}"]`)?.focus()
  })

  const change = (next: PortRow[], focus: string | null) => {
    focusNext.current = focus
    onChange(next)
  }
  const setField = (index: number, field: Field, value: string) =>
    onChange(ports.map((p, i) => (i === index ? { ...p, [field]: value } : p)))

  const move = (index: number, delta: -1 | 1) => {
    const key = ports[index].key
    const to = index + delta
    // 動いた先の端では、同じ向きのボタンが押せなくなる。そのときは、反対の向きのボタンへ
    const atEdge = to === 0 || to === ports.length - 1
    const dir = delta < 0 ? 'up' : 'down'
    const other = delta < 0 ? 'down' : 'up'
    change(movePort(ports, index, delta), `${key}:${atEdge ? other : dir}`)
  }
  const duplicate = (index: number) => {
    const next = duplicatePort(ports, index)
    change(next, `${next[index + 1].key}:label`)
  }
  const remove = (index: number) => {
    const next = removePort(ports, index)
    const neighbor = next[index] ?? next[index - 1]
    change(next, neighbor ? `${neighbor.key}:label` : 'add')
  }
  const add = () => {
    const row = newPort()
    change([...ports, row], `${row.key}:label`)
  }

  const listError = errors.ports
  const datalistId = `${id}-standards`
  const directionHelpId = `${id}-direction-help`
  const labelHelpId = `${id}-label-help`
  // 名前の欄が空の行に、手がかり（placeholder）として出す名前
  const names = portNames(ports)

  return (
    <div className="ports-editor" ref={root}>
      {ports.length === 0 && <p className="small">ポートはまだありません</p>}
      {/* 表示名と向きの説明は、行ごとに繰り返さず 1 回だけ出し、どの行の欄からも指す */}
      {ports.length > 0 && (
        <>
          <p className="small">
            表示名：<span id={labelHelpId}>{LABEL_HELP}</span>
          </p>
          <p className="small">
            向き：<span id={directionHelpId}>{DIRECTION_HELP}</span>
          </p>
        </>
      )}
      <ol className="port-rows">
        {ports.map((p, i) => {
          const n = i + 1
          // 誤りは、番号ではなく行の key で引く（DefinitionForm が結び付け直している）
          const rowError = errors[rowErrorKey(p.key)]
          const errorOf = (f: Field) => errors[rowErrorKey(p.key, f)]
          const errId = (f: string) => `${id}-${p.key}-${f}-error`
          const described = (f: Field) => {
            const ids = [
              errorOf(f) ? errId(f) : null,
              f === 'label' && rowError ? errId('row') : null,
              f === 'label' ? labelHelpId : null,
              f === 'direction' ? directionHelpId : null,
            ]
            return ids.filter((x) => x !== null).join(' ') || undefined
          }
          const invalid = (f: Field) => Boolean(errorOf(f) || (f === 'label' && rowError))
          const fieldError = (f: Field) =>
            errorOf(f) && (
              <span id={errId(f)} className="field-error">
                {errorOf(f)}
              </span>
            )
          return (
            <li key={p.key} className="port-row">
              <fieldset>
                <legend>ポート {n}</legend>
                <div className="port-fields">
                  <label className="field">
                    <span>表示名</span>
                    <input
                      aria-label={`ポート ${n} の表示名`}
                      data-focus={`${p.key}:label`}
                      value={p.label}
                      placeholder={names[i] || undefined}
                      onChange={(e) => setField(i, 'label', e.target.value)}
                      aria-invalid={invalid('label') || undefined}
                      aria-describedby={described('label')}
                    />
                    {fieldError('label')}
                  </label>
                  <label className="field">
                    <span>形</span>
                    <select
                      aria-label={`ポート ${n} の形`}
                      value={p.shape}
                      onChange={(e) => setField(i, 'shape', e.target.value)}
                      aria-invalid={invalid('shape') || undefined}
                      aria-describedby={described('shape')}
                    >
                      <option value="">選んでください</option>
                      {PORT_SHAPES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    {fieldError('shape')}
                  </label>
                  <label className="field">
                    <span>オスとメス</span>
                    <select
                      aria-label={`ポート ${n} のオスとメス`}
                      value={p.gender}
                      onChange={(e) => setField(i, 'gender', e.target.value)}
                      aria-invalid={invalid('gender') || undefined}
                      aria-describedby={described('gender')}
                    >
                      <option value="">選んでください</option>
                      <option value="male">オス</option>
                      <option value="female">メス</option>
                    </select>
                    {fieldError('gender')}
                  </label>
                  <label className="field">
                    <span>向き</span>
                    <select
                      aria-label={`ポート ${n} の向き`}
                      value={p.direction}
                      onChange={(e) => setField(i, 'direction', e.target.value)}
                      aria-invalid={invalid('direction') || undefined}
                      aria-describedby={described('direction')}
                    >
                      {DIRECTIONS.map((d) => (
                        <option key={d} value={d}>
                          {directionWord(p.shape, d)}
                        </option>
                      ))}
                    </select>
                    {fieldError('direction')}
                  </label>
                  <label className="field">
                    <span>規格</span>
                    <input
                      aria-label={`ポート ${n} の規格`}
                      list={datalistId}
                      value={p.standard}
                      onChange={(e) => setField(i, 'standard', e.target.value)}
                      aria-invalid={invalid('standard') || undefined}
                      aria-describedby={described('standard')}
                    />
                    {fieldError('standard')}
                  </label>
                </div>
                {rowError && (
                  <p id={errId('row')} className="field-error">
                    {rowError}
                  </p>
                )}
                {/* 上へ・下へ・消すは、アイコンだけ（名前と title は、ポートの番号つき）。端では押せない（disabled のまま）。
                    消す（赤いごみ箱）は、行の右の端に離して置く。複製は、表に無いので文字のまま（幅 390 px で 1 行に収まるよう、短く「複製」） */}
                <div className="port-actions">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`ポート ${n} を上へ`}
                    title="上へ"
                    data-focus={`${p.key}:up`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <IconUp aria-hidden="true" focusable="false" />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`ポート ${n} を下へ`}
                    title="下へ"
                    data-focus={`${p.key}:down`}
                    disabled={i === ports.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <IconDown aria-hidden="true" focusable="false" />
                  </button>
                  <button type="button" aria-label={`ポート ${n} を複製`} onClick={() => duplicate(i)}>
                    複製
                  </button>
                  <button
                    type="button"
                    className="icon-button icon-button-danger port-remove"
                    aria-label={`ポート ${n} を消す`}
                    title="消す"
                    onClick={() => remove(i)}
                  >
                    <IconDelete aria-hidden="true" focusable="false" />
                  </button>
                </div>
              </fieldset>
            </li>
          )
        })}
      </ol>
      {listError && (
        <p id={`${id}-list-error`} className="field-error">
          {listError}
        </p>
      )}
      <button
        type="button"
        data-focus="add"
        onClick={add}
        data-invalid={listError ? true : undefined}
        aria-describedby={listError ? `${id}-list-error` : undefined}
        className="icon-button icon-button-labeled"
      >
        <IconAdd aria-hidden="true" focusable="false" />
        <span>ポートを足す</span>
      </button>
      <datalist id={datalistId}>
        {STANDARDS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  )
}
