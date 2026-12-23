import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { definitionKeys, listMine } from '../../definitions/api'
import { kindLabel, titleOf } from '../../definitions/format'
import type { Summary } from '../../definitions/types'
import { useDialogFocus } from './useDialogFocus'
import { unplacedText, type DiagramActions } from './useDiagramActions'

type Props = {
  actions: DiagramActions
  // 置く位置（図の座標、整数）。置くときに決める（見えている範囲は、開いた後に変わりうるため）
  position: () => { x: number; y: number }
  onDone: () => void
  onCancel: () => void
}

// サーバの上限（実物の名前）
const NAME_MAX = 100

// 語で絞る。空白で区切った語が、すべて、種類か題名に含まれるもの（大文字と小文字は区別しない）
function matches(d: Summary, query: string): boolean {
  const text = `${kindLabel(d.kind)} ${titleOf(d)}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '')
    .every((w) => text.includes(w))
}

// 実物を置く。自分の定義から選び、名前（任意）を付ける
export default function AddItemDialog({ actions, position, onDone, onCancel }: Props) {
  const id = useId()
  const mine = useQuery({ queryKey: definitionKeys.mine(), queryFn: listMine })
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [errors, setErrors] = useState<{ fields: Record<string, string>; top: string | null }>({ fields: {}, top: null })
  const { container, first, onKeyDown } = useDialogFocus<HTMLInputElement>(onCancel, actions.busy)

  // 定義の一覧が届いたら、語の欄へ（開いたときは、まだ欄が無いことがある）
  const ready = mine.data !== undefined && mine.data.length > 0
  useEffect(() => {
    if (ready && (document.activeElement === container.current || document.activeElement === document.body)) first.current?.focus()
  }, [ready, container, first])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (chosen === null) {
      setErrors({ fields: { definition_id: '置く定義を選んでください' }, top: null })
      return
    }
    const trimmed = name.trim()
    const outcome = await actions.addItem({ definition_id: chosen, name: trimmed === '' ? null : trimmed, ...position() })
    if (outcome.ok || outcome.closed) onDone()
    // 欄を出しているもの（定義、名前）は欄の下に、ほかは上にまとめて出す
    else setErrors({ fields: outcome.fields, top: unplacedText(outcome, ['definition_id', 'name']) })
  }

  const shown = mine.data?.filter((d) => matches(d, query)) ?? []
  const fieldError = (key: string) =>
    errors.fields[key] ? (
      <span id={`${id}-${key}-error`} className="field-error">
        {errors.fields[key]}
      </span>
    ) : null
  const invalid = (key: string) =>
    errors.fields[key] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${key}-error` } : {}

  return (
    <section
      ref={container}
      role="dialog"
      aria-labelledby={`${id}-title`}
      className="diagram-dialog"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <h2 id={`${id}-title`}>実物を置く</h2>
      {mine.isPending && <p>読み込み中…</p>}
      {mine.isError && codeOf(mine.error) !== 'UNAUTHENTICATED' && (
        <p role="alert" className="error">
          {messageFor(codeOf(mine.error))}
        </p>
      )}
      {mine.data?.length === 0 && (
        <div>
          <p>先に、定義を登録するか、ほかの人の定義を取り込んでください</p>
          <div className="actions">
            <Link to="/definitions/new" className="button-link">
              定義を登録する
            </Link>
            <Link to="/catalog" className="button-link">
              定義を探す
            </Link>
          </div>
        </div>
      )}
      {ready && (
        <form onSubmit={(e) => void submit(e)} noValidate className="diagram-dialog-form">
          {errors.top && (
            <p role="alert" className="error">
              {errors.top}
            </p>
          )}
          <div className="field">
            <label htmlFor={`${id}-query`}>定義を語で絞る</label>
            <input ref={first} id={`${id}-query`} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <fieldset className="definition-choices" {...invalid('definition_id')}>
            <legend>定義</legend>
            {shown.length === 0 && <p className="small">当てはまる定義がありません</p>}
            {shown.map((d) => (
              <label key={d.id} className="definition-choice">
                <input type="radio" name={`${id}-definition`} checked={chosen === d.id} onChange={() => setChosen(d.id)} />
                <span className={`kind kind-${d.kind}`}>{kindLabel(d.kind)}</span> <span>{titleOf(d)}</span>
              </label>
            ))}
          </fieldset>
          {fieldError('definition_id')}
          <div className="field">
            <label htmlFor={`${id}-name`}>名前（任意）</label>
            <input
              id={`${id}-name`}
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              {...invalid('name')}
            />
            {fieldError('name')}
          </div>
          <div className="actions">
            <button type="submit" className="primary" aria-disabled={actions.busy}>
              置く
            </button>
            <button type="button" onClick={onCancel} disabled={actions.busy}>
              やめる
            </button>
          </div>
        </form>
      )}
      {!ready && (
        <div className="actions">
          <button type="button" onClick={onCancel}>
            やめる
          </button>
        </div>
      )}
    </section>
  )
}
