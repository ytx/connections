// 種類で絞る（設計書 5.6、5.7）。ポートの形の仲間と、URL の ?only= の読み書き。
// 形と仲間の対応は、画面の中でここだけに持つ（結線図と配置図は、どちらもここを使う）。
// 図のページと一緒に、後から読み込む（最初に読み込む JavaScript に入れない）
import { useSearchParams } from 'react-router'

export type Family = 'usb' | 'video' | 'network' | 'power' | 'audio' | 'other'

// 帯の「絞る」に並べる順
export const FAMILIES: { id: Family; label: string }[] = [
  { id: 'usb', label: 'USB' },
  { id: 'video', label: '映像' },
  { id: 'network', label: 'ネットワーク' },
  { id: 'power', label: '電源' },
  { id: 'audio', label: '音声' },
  { id: 'other', label: 'そのほか' },
]

// 形のコード（definitions/portShapes.ts の PORT_SHAPES）→ 仲間。形を足したら、ここにも足す（families.test.ts が見張る）
export const SHAPE_FAMILY: Readonly<Record<string, Family>> = {
  'usb-a': 'usb',
  'usb-b': 'usb',
  'usb-c': 'usb',
  'usb-micro-b': 'usb',
  'usb-mini-b': 'usb',
  lightning: 'usb',
  hdmi: 'video',
  'hdmi-mini': 'video',
  'hdmi-micro': 'video',
  displayport: 'video',
  'mini-displayport': 'video',
  dvi: 'video',
  vga: 'video',
  rj45: 'network',
  rj11: 'network',
  sfp: 'network',
  ac: 'power',
  'iec-c13-c14': 'power',
  'iec-c5-c6': 'power',
  'iec-c7-c8': 'power',
  'dc-barrel': 'power',
  'audio-3.5mm': 'audio',
  'audio-6.35mm': 'audio',
  rca: 'audio',
  optical: 'audio',
  xlr: 'audio',
  speaker: 'audio',
  'coax-f': 'other',
  other: 'other',
}

const BY_SHAPE = new Map(Object.entries(SHAPE_FAMILY))
const LABELS = new Map(FAMILIES.map((f) => [f.id, f.label]))
const ORDER = FAMILIES.map((f) => f.id)

// 形の仲間。表に無い形は「そのほか」
export const familyOf = (shape: string): Family => BY_SHAPE.get(shape) ?? 'other'

export const familyLabel = (family: Family): string => LABELS.get(family) ?? family

// 形の並びの仲間（重ねない。FAMILIES の順）。図の 1 本の線の仲間は、両端の端子の形から、これで決める
export function familiesOf(shapes: string[]): Family[] {
  const found = new Set(shapes.map(familyOf))
  return ORDER.filter((f) => found.has(f))
}

// 種類で絞っているとき、薄く描くか（結線図の箱と端子、配置図の実物で共通の決まり。設計書 5.6）。
// shapes は、その箱（端子なら、その端子 1 つ）の形。onVisibleLine は、見えている線（相手がこの図に無い印を含む）の端か。
// 薄くするのは、絞っていて、その仲間の形を持たず、見えている線の端でもないときだけ
export function dimmed(only: Family | null, shapes: string[], onVisibleLine: boolean): boolean {
  return only !== null && !onVisibleLine && !shapes.some((s) => familyOf(s) === only)
}

// 種類で絞って、線が 1 本も残らないときの「一覧」の文（結線図と配置図で同じ）
export const FILTERED_EMPTY_TEXT = 'この絞り込みの結線はありません'

// URL の検索の部分のキー
export const ONLY_PARAM = 'only'

// ?only= の値。6 つの仲間のどれかだけ。無い・知らない値は null（すべて）
export function parseOnly(value: string | null): Family | null {
  return ORDER.find((f) => f === value) ?? null
}

// パスに ?only= を付ける（null なら付けない）。場所の中の図と図の間のリンクは、すべて usePlacePaths（../placePaths）を通す
export const withOnly = (path: string, only: Family | null): string => (only === null ? path : `${path}?${ONLY_PARAM}=${only}`)

// いまの URL の絞り方（null はすべて）。変えるときは、帯の「絞る」のリンクで移る（履歴を足さない replace）
export function useOnly(): Family | null {
  const [params] = useSearchParams()
  return parseOnly(params.get(ONLY_PARAM))
}
