import { portNames } from './portNames'
import type { Diff, DiffResponse, MergeBody, Port } from './types'

// 差分の画面の選択。組ごとに、選んだ欄の名前かポートのキーを持つ（送る本文の 4 つのリストと同じ名前）
export type Group = 'fields' | 'add_ports' | 'update_ports' | 'remove_ports'
export type Selection = Record<Group, readonly string[]>

export function emptySelection(): Selection {
  return { fields: [], add_ports: [], update_ports: [], remove_ports: [] }
}

// 選んでいなければ入れ、選んでいれば外す。元の選択は書き換えない
export function toggle(selection: Selection, group: Group, key: string): Selection {
  const keys = selection[group]
  return { ...selection, [group]: keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key] }
}

// 差分の各組で、選べるもののキー（差分の並びのとおり）。結線で使っているポートは消せないので含めない
function choices(diff: Diff): Record<Group, string[]> {
  return {
    fields: diff.fields.map((f) => f.field),
    add_ports: diff.ports.added.map((p) => p.port_key),
    update_ports: diff.ports.changed.map((c) => c.port_key),
    remove_ports: diff.ports.missing.filter((m) => !m.in_use).map((m) => m.port.port_key),
  }
}

export function selectAll(diff: Diff): Selection {
  return choices(diff)
}

// 送る本文。選んだもののうち、差分にあって選べるものだけを、差分の並びで送る
export function toMergeBody(response: DiffResponse, selection: Selection): MergeBody {
  const c = choices(response.diff)
  const pick = (group: Group) => c[group].filter((k) => selection[group].includes(k))
  return {
    version: response.mine.version,
    other_id: response.other.id,
    other_version: response.other.version,
    fields: pick('fields'),
    add_ports: pick('add_ports'),
    update_ports: pick('update_ports'),
    remove_ports: pick('remove_ports'),
  }
}

const FIELD_LABELS: Record<string, string> = {
  kind: '種類',
  maker: 'メーカー',
  model: '型番',
  name: '製品名',
  purchase_url: '購入のリンク',
  manual_url: 'マニュアルのリンク',
  memo: 'メモ',
  width_cm: '幅',
  depth_cm: '奥行き',
  height_cm: '高さ',
  cable_length_cm: 'ケーブルの長さ',
}

// 欄の名前（画面に出す日本語）。知らない名前は、そのまま
export function fieldLabel(field: string): string {
  return Object.hasOwn(FIELD_LABELS, field) ? FIELD_LABELS[field] : field
}

// 差分の画面の、ポートの表示名。名前の無いポートの名前は、そのポートが属する定義の並びの中で作る。
// 自分の側は、自分の定義の全部のポート（minePorts）の並びで作る（番号まで、定義の画面や図と同じ）。
// 相手の側は、差分の応答が相手の全部のポートを持たないので、そのポートだけで作る（番号は付かない）。
// 自分の並びに無いポート（読み直しの途中など）も、そのポートだけで作る
export function diffPortNamer(minePorts: readonly Port[]): { mine: (p: Port) => string; other: (p: Port) => string } {
  const names = portNames(minePorts)
  const byKey = new Map(minePorts.map((p, i) => [p.port_key, names[i]]))
  const alone = (p: Port) => portNames([p])[0]
  return { mine: (p) => byKey.get(p.port_key) ?? alone(p), other: alone }
}
