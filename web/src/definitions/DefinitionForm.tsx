import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiFailure } from '../api/client'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { kindLabel } from './format'
import { bindPortErrors, fieldErrorTarget, toInput, type FieldErrors, type FormState } from './form'
import PortsEditor from './PortsEditor'
import { KINDS, type DefinitionInput } from './types'

type Props = {
  initial: FormState
  submitLabel: string
  // 送った結果の誤り（無ければ null）
  error: unknown
  // 送る。送り終わるまで（Promise が決着するまで）、次は送らない
  onSubmit: (input: DefinitionInput) => Promise<unknown>
  // 409（ほかの画面で変更されている）のときに出す「読み込み直す」
  onReload?: () => void
  // 書きかけ（欄を 1 つでも、最初の内容から変えた）かを知らせる。モーダルの閉じる前の確かめに使う
  onDirty?: (dirty: boolean) => void
  // 新しく登録する（登録のモーダル）。真のときだけ、フォームの上に、見える範囲の案内（あなただけが使える）を出す。
  // 定義を変える画面では出さない（公開済みの定義でも「あなただけ」と読めてしまうため。公開の状態は、定義の画面にある）
  creating?: boolean
}

// 欄の下に文を出せる、上の欄の名前。これ以外（種類、版番号など。画面の操作では起きない）と、
// ポートの数を超える行の誤りは、フォームの上に出す
const PLACED = new Set([
  'maker',
  'model',
  'name',
  'purchase_url',
  'manual_url',
  'memo',
  'width_cm',
  'depth_cm',
  'height_cm',
  'cable_length_cm',
  'ports',
])

type TextKey = 'maker' | 'model' | 'name' | 'purchase_url' | 'manual_url' | 'width_cm' | 'depth_cm' | 'height_cm' | 'cable_length_cm'

// 定義の登録と変更のフォーム。送る前に画面で確かめるのは、型番と製品名の両方が空と、数値でない大きさだけ
export default function DefinitionForm({ initial, submitLabel, error, onSubmit, onReload, onDirty, creating = false }: Props) {
  const id = useId()
  const { busy, run } = useBusy()
  const [state, setState] = useState(initial)
  // 書きかけ：最初の内容と違う（変えて元に戻したら、書きかけではない）
  const [first] = useState(() => JSON.stringify(initial))
  const dirty = JSON.stringify(state) !== first
  useEffect(() => {
    onDirty?.(dirty)
  }, [dirty, onDirty])
  // 画面で見つけた誤り。送るたびに作り直す（null なら、サーバの誤りを出す）
  const [clientErrors, setClientErrors] = useState<FieldErrors | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const topRef = useRef<HTMLDivElement>(null)

  const code = error ? codeOf(error) : null
  // サーバの 422 の欄ごとの文。ポートの誤りは、受け取った時点の行の key に結び付け直して持つ
  // （番号のままだと、並べ替えや削除の後に、別の行の下に出る）
  const bindServer = (e: unknown, ports: FormState['ports']): FieldErrors =>
    e instanceof ApiFailure && e.error.code === 'VALIDATION' ? bindPortErrors(e.error.fields, ports) : {}
  const [serverErrors, setServerErrors] = useState(() => bindServer(error, initial.ports))
  const [boundError, setBoundError] = useState(error)
  if (error !== boundError) {
    setBoundError(error)
    setServerErrors(bindServer(error, state.ports))
  }
  const errors = clientErrors ?? serverErrors
  // 結び付け直せなかった誤り（上の欄の名前以外、ポートの数を超える行）は、フォームの上に出す。
  // 行に結び付けた誤り（row:…）は、その行が消えていれば出さない
  const unplaced = Object.entries(errors).filter(([key]) => {
    if (key.startsWith('row:')) return false
    const t = fieldErrorTarget(key)
    if (t.row === null) return !PLACED.has(key) || (key === 'cable_length_cm' && state.kind !== 'cable')
    return true
  })
  // 鍵が切れたときは、案内の画面に移るので、ここでは出さない
  // 結線で使っているポートを消そうとしたときは、サーバの文（消せないポートの名前入り）を優先して出す
  const serverMessage = code === 'PORT_IN_USE' && error instanceof ApiFailure ? error.error.message : ''
  const topMessage =
    code && code !== 'VALIDATION' && code !== 'UNAUTHENTICATED' ? serverMessage || messageFor(code) : null

  // 誤りが出たら、最初の誤りの欄（画面の上から）にフォーカスを移す。欄が無ければ、上の文へ
  useEffect(() => {
    if (clientErrors === null && error == null) return
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')
    ;(first ?? topRef.current)?.focus()
  }, [clientErrors, error])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setState((s) => ({ ...s, [key]: value }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const r = toInput(state)
    if (!r.ok) {
      setClientErrors(r.errors)
      return
    }
    setClientErrors(null)
    // 送っている最中は、もう 1 回は送らない（useBusy の ref で、描き直しの前の 2 回目も止める）
    void run(() => onSubmit(r.input))
  }

  const errId = (key: string) => `${id}-${key}-error`
  // 説明は、誤りの文、手がかりの文の順（hintId は、手がかりの文があるときだけ）
  const fieldProps = (key: string, hintId?: string) => ({
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': [errors[key] ? errId(key) : null, hintId ?? null].filter((x) => x !== null).join(' ') || undefined,
  })
  const fieldError = (key: string): ReactNode =>
    errors[key] && (
      <span id={errId(key)} className="field-error">
        {errors[key]}
      </span>
    )

  // ラベルは文字だけにする（誤りの文と手がかりの文は、名前に入れない）
  const text = (key: TextKey, label: string, extra: { hint?: string; type?: string; decimal?: boolean } = {}) => {
    const hintId = extra.hint ? `${id}-${key}-hint` : undefined
    return (
      <div className="field">
        <span className="field-label">
          <label htmlFor={`${id}-${key}`}>{label}</label>
        </span>
        <input
          id={`${id}-${key}`}
          type={extra.type ?? 'text'}
          inputMode={extra.decimal ? 'decimal' : undefined}
          value={state[key]}
          onChange={(e) => set(key, e.target.value)}
          {...fieldProps(key, hintId)}
        />
        {extra.hint && (
          <span id={hintId} className="field-hint">
            {extra.hint}
          </span>
        )}
        {fieldError(key)}
      </div>
    )
  }

  return (
    <form ref={formRef} className="definition-form" onSubmit={submit} noValidate>
      <div ref={topRef} tabIndex={-1} className="form-top">
        {(topMessage || unplaced.length > 0) && (
          <div role="alert" className="error">
            {topMessage && <p>{topMessage}</p>}
            {unplaced.map(([key, message]) => (
              <p key={key}>{message}</p>
            ))}
            {code === 'PORT_IN_USE' && <p>結線を外してから、消してください</p>}
            {code === 'VERSION_CONFLICT' && onReload && (
              <>
                <p>読み込み直すと、いまの入力は消えます</p>
                <button type="button" onClick={onReload}>
                  読み込み直す
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {creating && (
        <p className="form-note">
          登録した定義は、あなただけが使えます。『みんなに公開する』を押して、確認を通ると、メモとリンクも含めて、ほかの人が探して見られます
        </p>
      )}

      <fieldset className="kinds">
        <legend>種類</legend>
        {KINDS.map((k) => (
          <label key={k} className="radio">
            <input type="radio" name={`${id}-kind`} value={k} checked={state.kind === k} onChange={() => set('kind', k)} />
            {kindLabel(k)}
          </label>
        ))}
      </fieldset>

      {text('maker', 'メーカー')}
      {text('model', '型番')}
      {text('name', '製品名', { hint: '空なら、型番を名前として使います' })}
      {text('purchase_url', '購入のリンク', { type: 'url' })}
      {text('manual_url', 'マニュアルのリンク', { type: 'url' })}
      <div className="field">
        <label htmlFor={`${id}-memo`} className="field-label">
          メモ
        </label>
        <textarea
          id={`${id}-memo`}
          rows={4}
          value={state.memo}
          onChange={(e) => set('memo', e.target.value)}
          {...fieldProps('memo')}
          aria-describedby={errors.memo ? `${errId('memo')} ${id}-memo-hint` : `${id}-memo-hint`}
        />
        <span id={`${id}-memo-hint`} className="field-hint">
          公開すると、メモも、ほかの人に見えます
        </span>
        {fieldError('memo')}
      </div>

      <div className="sizes">
        {text('width_cm', '幅（cm）', { decimal: true })}
        {text('depth_cm', '奥行き（cm）', { decimal: true })}
        {text('height_cm', '高さ（cm）', { decimal: true })}
        {state.kind === 'cable' && text('cable_length_cm', 'ケーブルの長さ（cm）', { decimal: true })}
      </div>

      <fieldset className="ports">
        <legend>ポート</legend>
        <PortsEditor ports={state.ports} errors={errors} onChange={(ports) => set('ports', ports)} />
      </fieldset>

      <div className="actions">
        <button type="submit" className="primary" aria-disabled={busy ? true : undefined}>
          {submitLabel}
        </button>
      </div>
    </form>
  )
}
