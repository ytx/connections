import { useId, useState, type FormEvent } from 'react'
import { NOT_NUMBER, parseSize } from '../../definitions/form'
import { titleOf } from '../../definitions/format'
import type { GraphDefinition, Item } from '../types'
import { lengthLabel } from './labels'
import { unplacedText, type DiagramActions } from './useDiagramActions'

type Props = {
  item: Item
  definition: GraphDefinition
  // 名前の欄を出すか（ケーブルの線では、長さだけ）
  withName: boolean
  // 結線図（useDiagramActions）と配置図（usePlanActions）の、どちらの操作でもよい
  actions: Pick<DiagramActions, 'busy' | 'updateItem'>
  // 書きかけ（いまの値と違う入力）があるか。入力のたび、保存できたときに知らせる
  onDraft?: (dirty: boolean) => void
}

// サーバの上限（実物の名前）
const NAME_MAX = 100

// 実物の名前と、ケーブルなら長さ（cm）を変える。サーバは両方のキーを求めるので、出していない欄は、いまの値で送る。
// 長さの範囲（0.1〜999.9、小数 1 桁）は、サーバが確かめる（誤りは欄の下に出す）
export default function ItemForm({ item, definition, withName, actions, onDraft }: Props) {
  const id = useId()
  const [name, setName] = useState(item.name ?? '')
  const [length, setLength] = useState(item.cable_length_cm === null ? '' : String(item.cable_length_cm))
  const [errors, setErrors] = useState<{ fields: Record<string, string>; top: string | null }>({ fields: {}, top: null })
  const [saved, setSaved] = useState(false)
  const isCable = definition.kind === 'cable'
  const savedName = item.name ?? ''
  const savedLength = item.cable_length_cm === null ? '' : String(item.cable_length_cm)
  const report = (nextName: string, nextLength: string) =>
    onDraft?.((withName && nextName !== savedName) || (isCable && nextLength !== savedLength))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    const cm = isCable ? parseSize(length) : null
    if (cm === undefined) {
      setErrors({ fields: { cable_length_cm: NOT_NUMBER }, top: null })
      return
    }
    const trimmed = name.trim()
    const outcome = await actions.updateItem(item.id, {
      name: withName ? (trimmed === '' ? null : trimmed) : item.name,
      cable_length_cm: cm,
    })
    if (outcome.ok) {
      setErrors({ fields: {}, top: null })
      setSaved(true)
      onDraft?.(false)
    } else if (!outcome.closed) {
      // 欄を出しているものは欄の下に、ほかは上にまとめて出す
      const placed = [withName ? 'name' : '', isCable ? 'cable_length_cm' : ''].filter((k) => k !== '')
      setErrors({ fields: outcome.fields, top: unplacedText(outcome, placed) })
    }
  }

  const fieldProps = (key: string, hint?: string) => {
    const described = [errors.fields[key] ? `${id}-${key}-error` : '', hint ?? ''].filter((s) => s !== '').join(' ')
    return {
      'aria-invalid': errors.fields[key] ? true : undefined,
      'aria-describedby': described === '' ? undefined : described,
    }
  }
  const fieldError = (key: string) =>
    errors.fields[key] ? (
      <span id={`${id}-${key}-error`} className="field-error">
        {errors.fields[key]}
      </span>
    ) : null

  return (
    <form className="item-form" onSubmit={(e) => void submit(e)} noValidate>
      {errors.top && (
        <p role="alert" className="error">
          {errors.top}
        </p>
      )}
      {withName && (
        <div className="field">
          <label htmlFor={`${id}-name`}>名前</label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={NAME_MAX}
            placeholder={titleOf(definition)}
            onChange={(e) => {
              setName(e.target.value)
              report(e.target.value, length)
            }}
            {...fieldProps('name', `${id}-name-hint`)}
          />
          <span id={`${id}-name-hint`} className="field-hint">
            空にすると、定義の名前を出します
          </span>
          {fieldError('name')}
        </div>
      )}
      {isCable && (
        <div className="field">
          <label htmlFor={`${id}-length`}>長さ（cm）</label>
          <input
            id={`${id}-length`}
            inputMode="decimal"
            value={length}
            onChange={(e) => {
              setLength(e.target.value)
              report(name, e.target.value)
            }}
            {...fieldProps('cable_length_cm', `${id}-length-hint`)}
          />
          <span id={`${id}-length-hint`} className="field-hint">
            {definition.cable_length_cm === null
              ? '0.1〜999.9。空は指定なし'
              : `0.1〜999.9。空にすると、定義の長さ（${lengthLabel(definition.cable_length_cm)}）を使います`}
          </span>
          {fieldError('cable_length_cm')}
        </div>
      )}
      <div className="actions">
        <button type="submit" className="primary" aria-disabled={actions.busy}>
          保存する
        </button>
        {saved && (
          <span role="status" className="small">
            保存しました
          </span>
        )}
      </div>
    </form>
  )
}
