import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { unplacedText, type Outcome } from '../outcome'
import type { Furniture, Room } from '../types'
import { parseCm, sizeMessage } from './cm'
import { useDraft } from './useDraft'
import type { PlanActions } from './usePlanActions'

// サーバの決まり（Furniture::NAME_MAX、RoomInput::MIN_FURNITURE）。大きさの上限は、部屋の幅と奥行き
const NAME_MAX = 60
const MIN_CM = 5
const NAME_MESSAGE = '名前を入れてください'

type Field = 'name' | 'width_cm' | 'depth_cm'
const FIELDS: readonly string[] = ['name', 'width_cm', 'depth_cm']
// 足すときの位置の欄（画面では入れない）の誤りは、その向きの大きさの欄に出す（横にはみ出せば幅、縦なら奥行き）
const SHOWN_AT: Record<string, Field> = { x_cm: 'width_cm', y_cm: 'depth_cm' }
type Errors = { fields: Partial<Record<Field, string>>; top: string | null }
const NO_ERRORS: Errors = { fields: {}, top: null }

function errorsOf(outcome: Outcome): Errors {
  if (outcome.ok) return NO_ERRORS
  const fields: Errors['fields'] = {}
  const placed: string[] = []
  for (const [key, text] of Object.entries(outcome.fields)) {
    const at = FIELDS.includes(key) ? (key as Field) : SHOWN_AT[key]
    if (at === undefined) continue
    fields[at] = fields[at] ? `${fields[at]}。${text}` : text
    placed.push(key)
  }
  return { fields, top: unplacedText(outcome, placed) }
}

type Props = {
  room: Room
  // 変えるときは、その家具（欄の初めの値）。足すときは無し（部屋の真ん中に足す）
  furniture?: Furniture
  actions: PlanActions
  // 足し終えたとき
  onDone?: () => void
  // 渡すと「やめる」のボタンを出し、Esc でもやめる（送っている最中は、やめない）
  onCancel?: () => void
  // 開いたときに、名前の欄へフォーカスを移す
  focusOnOpen?: boolean
}

// 家具の名前と大きさ（幅、奥行き。cm の整数、5 cm〜部屋の大きさ）。足すときと変えるときに使う。
// 部屋に入らない大きさは、送らずに欄に文を出す
export default function FurnitureForm({ room, furniture, actions, onDone, onCancel, focusOnOpen = false }: Props) {
  const id = useId()
  // 変えるときは、取り直したサーバの値を出す（書き換えた欄は、そのまま）
  const nameField = useDraft(furniture?.name ?? '')
  const widthField = useDraft(furniture ? String(furniture.width_cm) : '')
  const depthField = useDraft(furniture ? String(furniture.depth_cm) : '')
  const [name, width, depth] = [nameField.value, widthField.value, depthField.value]
  const [errors, setErrors] = useState<Errors>(NO_ERRORS)
  const [saved, setSaved] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusOnOpen) nameInput.current?.focus()
  }, [focusOnOpen])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (actions.busy) return
    setSaved(false)
    const trimmed = name.trim()
    const w = parseCm(width, MIN_CM, room.width_cm)
    const d = parseCm(depth, MIN_CM, room.depth_cm)
    if (trimmed === '' || w === null || d === null) {
      const fields: Errors['fields'] = {}
      if (trimmed === '') fields.name = NAME_MESSAGE
      if (w === null) fields.width_cm = sizeMessage(MIN_CM, room.width_cm)
      if (d === null) fields.depth_cm = sizeMessage(MIN_CM, room.depth_cm)
      setErrors({ fields, top: null })
      return
    }
    setErrors(NO_ERRORS)
    const input = { name: trimmed, width_cm: w, depth_cm: d }
    const outcome = furniture ? await actions.updateFurniture(furniture.id, input) : await actions.addFurniture(input)
    if (outcome.ok) {
      nameField.saved(name)
      widthField.saved(width)
      depthField.saved(depth)
      if (furniture) setSaved(true)
      onDone?.()
    } else if (!outcome.closed) {
      setErrors(errorsOf(outcome))
    }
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
      className="room-form furniture-form"
      onSubmit={(e) => void submit(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onCancel && !actions.busy) {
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
          <label htmlFor={`${id}-name`}>家具の名前</label>
          <input ref={nameInput} id={`${id}-name`} value={name} maxLength={NAME_MAX} onChange={(e) => nameField.set(e.target.value)} {...fieldProps('name')} />
          {fieldError('name')}
        </div>
        <div className="field room-form-size">
          <label htmlFor={`${id}-width`}>幅（cm）</label>
          <input id={`${id}-width`} inputMode="numeric" value={width} onChange={(e) => widthField.set(e.target.value)} {...fieldProps('width_cm')} />
          {fieldError('width_cm')}
        </div>
        <div className="field room-form-size">
          <label htmlFor={`${id}-depth`}>奥行き（cm）</label>
          <input id={`${id}-depth`} inputMode="numeric" value={depth} onChange={(e) => depthField.set(e.target.value)} {...fieldProps('depth_cm')} />
          {fieldError('depth_cm')}
        </div>
      </div>
      <p className="field-hint">
        幅は {MIN_CM}〜{room.width_cm} cm、奥行きは {MIN_CM}〜{room.depth_cm} cm の整数{furniture ? '' : '。部屋の真ん中に置きます'}
      </p>
      <div className="actions">
        <button type="submit" className="primary" aria-disabled={actions.busy}>
          {furniture ? '保存する' : '家具を足す'}
        </button>
        {onCancel && (
          <button type="button" onClick={() => !actions.busy && onCancel()} aria-disabled={actions.busy}>
            やめる
          </button>
        )}
        {saved && (
          <span role="status" className="small">
            保存しました
          </span>
        )}
      </div>
    </form>
  )
}
