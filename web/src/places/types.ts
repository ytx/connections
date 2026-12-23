import { z } from 'zod/mini'
import { Direction, Kind } from '../definitions/types'

// 場所、実物、結線の API の応答の形（サーバの api/src/Places のコントローラと同じ）。
// スキーマと型を同じ名前で書き出す（`Graph.safeParse(...)` と `type Graph`）

export const Place = z.object({
  id: z.int(),
  name: z.string(),
  // その場所の実物の数
  item_count: z.int(),
  updated_at: z.string(),
})
export type Place = z.infer<typeof Place>

// graph の定義のポート。id はポートの行の id（結線の port_id に使う）
export const GraphPort = z.object({
  id: z.int(),
  port_key: z.string(),
  label: z.string(),
  shape: z.string(),
  gender: z.string(),
  standard: z.string(),
  direction: Direction,
})
export type GraphPort = z.infer<typeof GraphPort>

// graph の定義。その場所の実物が使う定義だけが、id の順に来る。ポートは並びの順
export const GraphDefinition = z.object({
  id: z.int(),
  kind: Kind,
  maker: z.string(),
  model: z.string(),
  name: z.string(),
  cable_length_cm: z.nullable(z.number()),
  ports: z.array(GraphPort),
})
export type GraphDefinition = z.infer<typeof GraphDefinition>

// 実物。名前は任意（null なら定義の名前を出す）。x、y は図の座標（整数）。
// cable_length_cm は、ケーブルの実物ごとの長さの上書き（ケーブルでなければ、いつも null）
export const Item = z.object({
  id: z.int(),
  definition_id: z.int(),
  name: z.nullable(z.string()),
  x: z.int(),
  y: z.int(),
  cable_length_cm: z.nullable(z.number()),
})
export type Item = z.infer<typeof Item>

// 結線の端（実物と、そのポートの行の id）
export const End = z.object({ item_id: z.int(), port_id: z.int() })
export type End = z.infer<typeof End>

// 両端の形が違う（shape）、形は同じでオスとメスの組でない（gender）。サーバが、読むたびに計算する
export const WARNINGS = ['shape', 'gender'] as const
export const Warning = z.enum(WARNINGS)
export type Warning = z.infer<typeof Warning>

export const Connection = z.object({
  id: z.int(),
  a: End,
  b: End,
  warning: z.nullable(Warning),
})
export type Connection = z.infer<typeof Connection>

// GET /places/{id}/graph の応答
export const Graph = z.object({
  place: z.object({ id: z.int(), name: z.string() }),
  definitions: z.array(GraphDefinition),
  items: z.array(Item),
  connections: z.array(Connection),
})
export type Graph = z.infer<typeof Graph>

// POST /places/{id}/items の応答。作った実物と、その定義
export const AddedItem = z.object({ item: Item, definition: GraphDefinition })
export type AddedItem = z.infer<typeof AddedItem>

// 結線を作る・ケーブルを替える、の応答。ケーブルの実物を作ったときだけ、item と definition が入る
export const ConnectResult = z.object({
  connections: z.array(Connection),
  item: z.nullable(Item),
  definition: z.nullable(GraphDefinition),
})
export type ConnectResult = z.infer<typeof ConnectResult>

// ---- 送る本文の型。サーバはキーの組がちょうど合うものだけを受けるので、誤った組み合わせを型で書けないようにする

// 実物を置く。名前と長さは省くと null
export type NewItem = {
  definition_id: number
  x: number
  y: number
  name?: string | null
  cable_length_cm?: number | null
}

// 実物を変える。サーバは両方のキーを求める（変えない欄も、いまの値で送る）
export type ItemUpdate = { name: string | null; cable_length_cm: number | null }

export type Position = { id: number; x: number; y: number }

// 結線のはさみ方。直接（null）、置いてあるケーブル、ケーブルの定義から新しく作る（その位置に置く）
export type ViaItem = { item_id: number; definition_id?: never; x?: never; y?: never }
export type ViaNew = { definition_id: number; x: number; y: number; item_id?: never }
export type Via = null | ViaItem | ViaNew

export type ConnectInput = { a: End; b: End; via: Via }

// ケーブルを替える相手。置いてあるケーブルか、ケーブルの定義から新しく作る
export type SwapWith = { item_id: number; definition_id?: never } | { definition_id: number; item_id?: never }
