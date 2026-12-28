import type { Kind, Source } from './types'

const KIND_LABELS: Record<Kind, string> = { device: '機器', cable: 'ケーブル', adapter: 'アダプタ' }
const GENDER_LABELS: Record<string, string> = { male: 'オス', female: 'メス' }

export function kindLabel(kind: Kind): string {
  return KIND_LABELS[kind]
}

// 知らない値は、そのまま
export function genderLabel(gender: string): string {
  return Object.hasOwn(GENDER_LABELS, gender) ? GENDER_LABELS[gender] : gender
}

// 定義の名前。メーカー、型番、製品名のうち、空でないものを空白でつなぐ（製品名が空なら「メーカー 型番」）
export function titleOf({ maker, model, name }: { maker: string; model: string; name: string }): string {
  return [maker, model, name]
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .join(' ')
}

// 汎用の定義から取り込んだ定義の、題名の後に付ける印（同じ名前の、自分で登録した定義と見分けるため）。
// 取り込み元が隠された・消されたときは、source が null なので付かない
export function genericMark({ source }: { source: Source | null }): string {
  return source?.generic ? '（汎用）' : ''
}

// 製品名だけを単独で出す所の名前。製品名が空なら、型番（メーカーは足さない。設計書 5.2）
export function definitionName({ model, name }: { model: string; name: string }): string {
  const n = name.trim()
  return n !== '' ? n : model.trim()
}

export function formatCm(n: number | null): string {
  return n === null ? '—' : `${n} cm`
}

// 2026-01-01T00:00:00Z（UTC）→ 2026/01/01（見ている人の時刻で）
export function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}

// 語で絞る。空白で区切った語が、すべて、種類か題名（メーカー、型番、製品名と、汎用の印）に含まれるか（大文字と小文字は区別しない）。
// 「定義」のモーダルの、自分の定義の絞り込み。行の題名に出る「（汎用）」でも絞れる
export function matchesQuery(
  d: { kind: Kind; maker: string; model: string; name: string; source?: Source | null },
  query: string,
): boolean {
  const text = `${kindLabel(d.kind)} ${titleOf(d)}${genericMark({ source: d.source ?? null })}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '')
    .every((w) => text.includes(w))
}
