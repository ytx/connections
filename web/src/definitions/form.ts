import type { DefinitionInput, Detail, Direction, Kind, PortInput } from './types'

// フォームの状態と、送る値との変換。部品から切り離した関数にする（form.test.ts で試す）

// ポートの 1 行。key は画面の中で行を見分けるためのもの（送らない）。
// port_key は、サーバから読んだポートにだけある（新しく足した行と、複製した行には無い）
export type PortRow = {
  key: string
  port_key?: string
  label: string
  shape: string
  gender: string
  standard: string
  direction: Direction
}

// 大きさは、入力のまま文字で持つ（送るときに数値にする）
export type FormState = {
  kind: Kind
  maker: string
  model: string
  name: string
  purchase_url: string
  manual_url: string
  memo: string
  width_cm: string
  depth_cm: string
  height_cm: string
  cable_length_cm: string
  ports: PortRow[]
}

// 欄の名前（サーバの error.fields と同じ。ports.2.label など）→ 文
export type FieldErrors = Record<string, string>

export type ToInputResult = { ok: true; input: DefinitionInput } | { ok: false; errors: FieldErrors }

export const SIZE_FIELDS = ['width_cm', 'depth_cm', 'height_cm', 'cable_length_cm'] as const

// サーバ（DefinitionInput.php）と同じ文
const NAME_OR_MODEL_REQUIRED = '型番か製品名の、どちらかを入れてください'
export const NOT_NUMBER = '数字で入れてください'

let seq = 0
const nextKey = () => `row-${++seq}`

export function newPort(): PortRow {
  return { key: nextKey(), label: '', shape: '', gender: '', standard: '', direction: 'none' }
}

export function emptyForm(): FormState {
  return {
    kind: 'device',
    maker: '',
    model: '',
    name: '',
    purchase_url: '',
    manual_url: '',
    memo: '',
    width_cm: '',
    depth_cm: '',
    height_cm: '',
    cable_length_cm: '',
    ports: [],
  }
}

const sizeText = (n: number | null) => (n === null ? '' : String(n))

export function fromDetail(d: Detail): FormState {
  return {
    kind: d.kind,
    maker: d.maker,
    model: d.model,
    name: d.name,
    purchase_url: d.purchase_url ?? '',
    manual_url: d.manual_url ?? '',
    memo: d.memo,
    width_cm: sizeText(d.width_cm),
    depth_cm: sizeText(d.depth_cm),
    height_cm: sizeText(d.height_cm),
    cable_length_cm: sizeText(d.cable_length_cm),
    ports: d.ports.map((p) => ({ ...p, key: nextKey() })),
  }
}

// 全角の数字、小数点、符号を半角にする
const toHalfWidth = (s: string) => s.replace(/[０-９．＋－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/

// 空は null、数値でなければ undefined。範囲（0.1〜9999.9）は、サーバに任せる（結線図の、実物の長さの欄も使う）
export function parseSize(raw: string): number | null | undefined {
  const s = toHalfWidth(raw).trim()
  if (s === '') return null
  return NUMBER.test(s) ? Number(s) : undefined
}

// 送る前に、画面で確かめるのは、型番と製品名の両方が空と、数値でない大きさだけ。細かい決まりは、サーバに任せる。
// 製品名とポートの名前は、任意（設計書 5.2、5.3）
export function toInput(s: FormState): ToInputResult {
  const errors: FieldErrors = {}
  if (s.name.trim() === '' && s.model.trim() === '') errors.name = NAME_OR_MODEL_REQUIRED

  const sizes = {} as Record<(typeof SIZE_FIELDS)[number], number | null>
  for (const f of SIZE_FIELDS) {
    // ケーブルの長さは、ケーブルのときだけ使う（ほかの種類では、入力が残っていても送らない）
    if (f === 'cable_length_cm' && s.kind !== 'cable') {
      sizes[f] = null
      continue
    }
    const n = parseSize(s[f])
    if (n === undefined) errors[f] = NOT_NUMBER
    sizes[f] = n ?? null
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors }

  const ports = s.ports.map(({ port_key, label, shape, gender, standard, direction }): PortInput => {
    const p: PortInput = { label, shape, gender, standard, direction }
    return port_key === undefined ? p : { port_key, ...p }
  })
  return {
    ok: true,
    input: {
      kind: s.kind,
      maker: s.maker,
      model: s.model,
      name: s.name,
      purchase_url: s.purchase_url.trim() === '' ? null : s.purchase_url.trim(),
      manual_url: s.manual_url.trim() === '' ? null : s.manual_url.trim(),
      memo: s.memo,
      ...sizes,
      ports,
    },
  }
}

// 複製の表示名。末尾の数字を 1 増やす（桁の 0 埋めは保つ）。数字が無ければ「 2」を付ける。
// 名前が空（空白だけも）なら、空のまま（名前の無いポートの番号は portNames が付ける）
function nextLabel(label: string): string {
  const t = label.trim()
  if (t === '') return ''
  const m = /^(.*?)(\d+)$/.exec(t)
  if (!m) return `${t} 2`.trim()
  return m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0')
}

// index の行を複製して、すぐ後ろに足す。複製は新しいポートなので、port_key を持たない
export function duplicatePort(ports: PortRow[], index: number): PortRow[] {
  const { port_key: _key, ...src } = ports[index]
  const copy: PortRow = { ...src, key: nextKey(), label: nextLabel(src.label) }
  return [...ports.slice(0, index + 1), copy, ...ports.slice(index + 1)]
}

// index の行を 1 つ上（-1）か下（+1）へ。端から外へは動かさない（同じ配列を返す）
export function movePort(ports: PortRow[], index: number, delta: -1 | 1): PortRow[] {
  const to = index + delta
  if (to < 0 || to >= ports.length) return ports
  const next = [...ports]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

export function removePort(ports: PortRow[], index: number): PortRow[] {
  return ports.filter((_, i) => i !== index)
}

// 誤りの欄の名前から、ポートの行（0 から）と欄を返す。ports.2.label → { row: 2, field: 'label' }
export function fieldErrorTarget(key: string): { row: number | null; field: string | null } {
  const m = /^ports\.(\d+)(?:\.(.+))?$/.exec(key)
  if (!m) return { row: null, field: key }
  return { row: Number(m[1]), field: m[2] ?? null }
}

// 行に結び付けた誤りの欄の名前。field を省くと、行そのものの誤り（ports.<i>、ports.<i>.port_key）
export function rowErrorKey(rowKey: string, field?: string): string {
  return field === undefined ? `row:${rowKey}` : `row:${rowKey}.${field}`
}

// サーバの誤り（ports.<i>.*）を、受け取った時点の行の key に結び付け直す。
// 並べ替え・削除・追加・複製の後も、誤りは元の行に付いたまま（消した行の誤りは、行と一緒に見えなくなる）。
// 行の番号がポートの数を超えるものは、そのまま残す（フォームの上に出す）
export function bindPortErrors(fields: FieldErrors, ports: PortRow[]): FieldErrors {
  const out: FieldErrors = {}
  for (const [key, message] of Object.entries(fields)) {
    const t = fieldErrorTarget(key)
    if (t.row === null || t.row >= ports.length) {
      out[key] = message
      continue
    }
    const rowKey = ports[t.row].key
    // 識別子の誤りは、行そのものの誤りとして出す（入力の欄が無いため）
    const target = t.field === null || t.field === 'port_key' ? rowErrorKey(rowKey) : rowErrorKey(rowKey, t.field)
    out[target] = out[target] ?? message
  }
  return out
}
