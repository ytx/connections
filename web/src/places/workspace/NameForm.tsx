import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiFailure } from '../../api/client'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import { parseCm, sizeMessage } from '../plan/cm'

// サーバの決まり（Rooms::NAME_MAX と Diagrams::NAME_MAX は、どちらも 60。RoomInput::MIN_ROOM、MAX_ROOM）
const NAME_MAX = 60
const MIN_CM = 50
const MAX_CM = 5000
const SIZE_MESSAGE = sizeMessage(MIN_CM, MAX_CM)
const NAME_MESSAGE = '名前を入れてください'

type Field = 'name' | 'width_cm' | 'depth_cm'
const FIELDS: readonly Field[] = ['name', 'width_cm', 'depth_cm']
type Errors = { fields: Partial<Record<Field, string>>; top: string | null }
const NO_ERRORS: Errors = { fields: {}, top: null }


// 送る内容。大きさは、withSize のときだけ入る
export type NameInput = { name: string; width_cm?: number; depth_cm?: number }

// サーバの誤り。欄のある文は欄に、ほかはフォームの上に出す。ログインの切れは、ログインの画面に任せる
function errorsOf(error: unknown, tooManyText: string): Errors {
  if (error instanceof ApiFailure && Object.keys(error.error.fields).length > 0) {
    const fields: Errors['fields'] = {}
    const rest: string[] = []
    for (const [key, text] of Object.entries(error.error.fields)) {
      if ((FIELDS as readonly string[]).includes(key)) fields[key as Field] = text
      else rest.push(text)
    }
    return { fields, top: rest.length > 0 ? rest.join(' ') : null }
  }
  const code = codeOf(error)
  if (code === 'UNAUTHENTICATED') return NO_ERRORS
  return { fields: {}, top: code === 'TOO_MANY' ? tooManyText : messageFor(code) }
}

type Props = {
  // 名前の欄のラベル（「部屋の名前」「結線図の名前」）と、数の上限（409 TOO_MANY）の文
  nameLabel: string
  tooManyText: string
  // 幅と奥行き（cm の整数）の欄も出すか（部屋）
  withSize?: boolean
  // 変えるときは、いまの値（欄の初めの値）。作るときは無し
  initial?: NameInput
  submitLabel: string
  // 送る。失敗（ApiFailure）は、このフォームが欄に出す
  save: (input: NameInput) => Promise<unknown>
  // 渡すと「やめる」のボタンを出し、Esc でもやめる（送っている最中は、やめない）
  onCancel?: () => void
  // 開いたときに、名前の欄へフォーカスを移す
  focusOnOpen?: boolean
  // 書きかけ（初めの値と違う。作るときは、どれかの欄に何か入っている）の有無が変わったとき（モーダルの、閉じる前の確かめに使う）
  onDirtyChange?: (dirty: boolean) => void
}

// 名前のフォーム（結線図）と、名前と大きさ（幅、奥行き。cm の整数）のフォーム（部屋）。作るときと変えるときに使う。
// 結線図・部屋の管理のモーダル（ManageModal）で使う
export default function NameForm(props: Props) {
  const { nameLabel, tooManyText, withSize = false, initial, submitLabel, save, onCancel, focusOnOpen = false, onDirtyChange } = props
  const id = useId()
  const [name, setName] = useState(initial?.name ?? '')
  const [width, setWidth] = useState(initial?.width_cm === undefined ? '' : String(initial.width_cm))
  const [depth, setDepth] = useState(initial?.depth_cm === undefined ? '' : String(initial.depth_cm))
  const [errors, setErrors] = useState<Errors>(NO_ERRORS)
  const { busy, run } = useBusy()
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusOnOpen) nameInput.current?.focus()
  }, [focusOnOpen])

  // 書きかけの有無を知らせる（名前は前後の空白を除いて比べる）
  const dirty =
    name.trim() !== (initial?.name ?? '') ||
    (withSize && (width !== (initial?.width_cm === undefined ? '' : String(initial.width_cm)) || depth !== (initial?.depth_cm === undefined ? '' : String(initial.depth_cm))))
  const dirtyChange = useRef(onDirtyChange)
  useEffect(() => {
    dirtyChange.current = onDirtyChange
  })
  useEffect(() => {
    dirtyChange.current?.(dirty)
  }, [dirty])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    const w = parseCm(width, MIN_CM, MAX_CM)
    const d = parseCm(depth, MIN_CM, MAX_CM)
    const fields: Errors['fields'] = {}
    if (trimmed === '') fields.name = NAME_MESSAGE
    if (withSize && w === null) fields.width_cm = SIZE_MESSAGE
    if (withSize && d === null) fields.depth_cm = SIZE_MESSAGE
    if (Object.keys(fields).length > 0) {
      setErrors({ fields, top: null })
      return
    }
    setErrors(NO_ERRORS)
    void run(async () => {
      try {
        await save(withSize && w !== null && d !== null ? { name: trimmed, width_cm: w, depth_cm: d } : { name: trimmed })
      } catch (err) {
        setErrors(errorsOf(err, tooManyText))
      }
    })
  }

  const fieldProps = (key: Field) => ({
    'aria-invalid': errors.fields[key] ? true : undefined,
    'aria-describedby': errors.fields[key] ? `${id}-${key}-error` : undefined,
  })
  const fieldError = (key: Field) =>
    errors.fields[key] ? (
      <span id={`${id}-${key}-error`} className="field-error">
        {errors.fields[key]}
      </span>
    ) : null

  return (
    <form
      className="room-form"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onCancel && !busy) {
          // 欄だけを閉じる（モーダルの中では、モーダルを閉じない。Modal は、preventDefault された Esc を見ない）
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
      }}
      noValidate
    >
      {errors.top && (
        <p role="alert" className="error">
          {errors.top}
        </p>
      )}
      <div className="room-form-fields">
        <div className="field room-form-name">
          <label htmlFor={`${id}-name`}>{nameLabel}</label>
          <input
            ref={nameInput}
            id={`${id}-name`}
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            {...fieldProps('name')}
          />
          {fieldError('name')}
        </div>
        {withSize && (
          <>
            <div className="field room-form-size">
              <label htmlFor={`${id}-width`}>幅（cm）</label>
              <input
                id={`${id}-width`}
                inputMode="numeric"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                {...fieldProps('width_cm')}
              />
              {fieldError('width_cm')}
            </div>
            <div className="field room-form-size">
              <label htmlFor={`${id}-depth`}>奥行き（cm）</label>
              <input
                id={`${id}-depth`}
                inputMode="numeric"
                value={depth}
                onChange={(e) => setDepth(e.target.value)}
                {...fieldProps('depth_cm')}
              />
              {fieldError('depth_cm')}
            </div>
          </>
        )}
      </div>
      {withSize && (
        <p className="field-hint">
          幅と奥行きは、{MIN_CM}〜{MAX_CM} cm の整数
        </p>
      )}
      <div className="actions">
        <button type="submit" className="primary" aria-disabled={busy}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={() => !busy && onCancel()} aria-disabled={busy}>
            やめる
          </button>
        )}
      </div>
    </form>
  )
}
