import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiFailure } from '../../api/client'
import { messageFor } from '../../api/session'
import { codeOf } from '../../app/queryClient'
import { useBusy } from '../../app/useBusy'
import type { Room, RoomInput } from '../types'

// サーバの決まり（Rooms::NAME_MAX、RoomInput::MIN_ROOM、MAX_ROOM）
const NAME_MAX = 60
const MIN_CM = 50
const MAX_CM = 5000
const SIZE_MESSAGE = `${MIN_CM} から ${MAX_CM} の整数（cm）で入れてください`
const NAME_MESSAGE = '名前を入れてください'

type Field = 'name' | 'width_cm' | 'depth_cm'
const FIELDS: readonly Field[] = ['name', 'width_cm', 'depth_cm']
type Errors = { fields: Partial<Record<Field, string>>; top: string | null }
const NO_ERRORS: Errors = { fields: {}, top: null }

// 全角の数字も受ける。整数で、範囲の中だけ
function parseCm(raw: string): number | null {
  const s = raw.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return n >= MIN_CM && n <= MAX_CM ? n : null
}

// サーバの誤り。欄のある文は欄に、ほかはフォームの上に出す。ログインの切れは、ログインの画面に任せる
function errorsOf(error: unknown): Errors {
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
  return { fields: {}, top: code === 'TOO_MANY' ? '部屋は 20 個までです' : messageFor(code) }
}

type Props = {
  // 変えるときは、いまの部屋（欄の初めの値）。作るときは無し
  room?: Room
  submitLabel: string
  // 送る。失敗（ApiFailure）は、このフォームが欄に出す
  save: (input: RoomInput) => Promise<unknown>
  // 渡すと「やめる」のボタンを出し、Esc でもやめる（送っている最中は、やめない）
  onCancel?: () => void
  // 開いたときに、名前の欄へフォーカスを移す
  focusOnOpen?: boolean
}

// 部屋の名前と大きさ（幅、奥行き。cm の整数）のフォーム。作るときと変えるときに使う
export default function RoomForm({ room, submitLabel, save, onCancel, focusOnOpen = false }: Props) {
  const id = useId()
  const [name, setName] = useState(room?.name ?? '')
  const [width, setWidth] = useState(room ? String(room.width_cm) : '')
  const [depth, setDepth] = useState(room ? String(room.depth_cm) : '')
  const [errors, setErrors] = useState<Errors>(NO_ERRORS)
  const { busy, run } = useBusy()
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusOnOpen) nameInput.current?.focus()
  }, [focusOnOpen])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    const w = parseCm(width)
    const d = parseCm(depth)
    const fields: Errors['fields'] = {}
    if (trimmed === '') fields.name = NAME_MESSAGE
    if (w === null) fields.width_cm = SIZE_MESSAGE
    if (d === null) fields.depth_cm = SIZE_MESSAGE
    if (w === null || d === null || trimmed === '') {
      setErrors({ fields, top: null })
      return
    }
    setErrors(NO_ERRORS)
    void run(async () => {
      try {
        await save({ name: trimmed, width_cm: w, depth_cm: d })
      } catch (err) {
        setErrors(errorsOf(err))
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
          <label htmlFor={`${id}-name`}>部屋の名前</label>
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
      </div>
      <p className="field-hint">
        幅と奥行きは、{MIN_CM}〜{MAX_CM} cm の整数
      </p>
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
