import { titleOf } from '../../definitions/format'
import type { End, GraphDefinition, Item } from '../types'
import type { Box, Line } from './model'

// 実物の題名。名前があれば名前。無ければ、定義のメーカー、型番、製品名を空白でつないだもの
export function itemTitle(item: Pick<Item, 'name'>, definition: Pick<GraphDefinition, 'maker' | 'model' | 'name'>): string {
  const name = item.name?.trim() ?? ''
  return name !== '' ? name : titleOf(definition)
}

// 長さ。100 cm で割り切れれば m（200 → 2 m）、それ以外は cm（50 → 50 cm、150.5 → 150.5 cm）
export function lengthLabel(cm: number): string {
  return cm % 100 === 0 ? `${cm / 100} m` : `${cm} cm`
}

// 配置図の、両端の中心を結ぶ直線の距離（表し方は lengthLabel と同じ）
export function distanceText(cm: number): string {
  return `直線 ${lengthLabel(cm)}`
}

// 配置図の線のラベル。「HDMI ケーブル（2 m）／直線 141.4 cm」
export function planLinkLabel(label: string, distanceCm: number): string {
  return `${label}／${distanceText(distanceCm)}`
}

// ケーブルの線のラベル。題名と、長さがあれば長さ。実物の長さ（上書き）が、定義の長さより優先
export function cableLabel(item: Pick<Item, 'name' | 'cable_length_cm'>, definition: GraphDefinition): string {
  const title = itemTitle(item, definition)
  const cm = item.cable_length_cm ?? definition.cable_length_cm
  return cm === null ? title : `${title}（${lengthLabel(cm)}）`
}

const WARNING_TEXTS = {
  shape: '端子の形が合いません',
  gender: 'オスとメスの組み合わせが合いません',
} as const

// 線の警告の文（図の線のラベルと、一覧に出す）。形・オス・メスはサーバの判定、向きは model.ts の判定。
// 向きは、ぶつかっている向きの言葉で「ホストどうしをつないでいます」
export function warningTexts(line: Pick<Line, 'warning' | 'directionWarning'>): string[] {
  const texts: string[] = []
  if (line.warning !== null) texts.push(WARNING_TEXTS[line.warning])
  if (line.directionWarning !== null) texts.push(`${line.directionWarning}どうしをつないでいます`)
  return texts
}

// 線の端の、実物の名前と端子。sep は、あいだの文字（文では「 の 」、選ぶ欄やボタンの名前では「 — 」）
export function endText(e: End, boxes: Box[], sep = ' の '): string {
  const box = boxes.find((b) => b.itemId === e.item_id)
  const port = box?.ports.find((p) => p.portId === e.port_id)
  return `${box?.title ?? '？'}${sep}${port?.label ?? '？'}`
}

// 線を文で表す（一覧と、図の線の読み上げの名前）。
// 「A の HDMI 1 — B の HDMI 入力（ケーブル: …）。注意: …」
export function lineText(line: Line, boxes: Box[]): string {
  let text = `${endText(line.from, boxes)} — ${endText(line.to, boxes)}`
  if (line.cableItemId !== null) text += `（ケーブル: ${line.label}）`
  const warnings = warningTexts(line)
  if (warnings.length > 0) text += `。注意: ${warnings.join('。')}`
  return text
}
