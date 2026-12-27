import { z } from 'zod/mini'

// 定義の API の応答の形（サーバの DefinitionController の応答と同じ）。
// スキーマと型を同じ名前で書き出す（`Detail.safeParse(...)` と `type Detail`）

export const KINDS = ['device', 'cable', 'adapter'] as const
export const Kind = z.enum(KINDS)
export type Kind = z.infer<typeof Kind>

export const GENDERS = ['male', 'female'] as const

// ポートの向き。指定なし（USB や LAN、ケーブルの端子など）、入力、出力。サーバはいつも返すので、必須。知らない値は通さない
export const DIRECTIONS = ['none', 'in', 'out'] as const
export const Direction = z.enum(DIRECTIONS)
export type Direction = z.infer<typeof Direction>

// 形のコードは、知らないものが来ても通す（表示はコードのまま）。
// オスとメスは、サーバが 2 つ以外を受け付けないが、表示に任せるため、同じく文字列で受ける
export const Port = z.object({
  port_key: z.string(),
  label: z.string(),
  shape: z.string(),
  gender: z.string(),
  standard: z.string(),
  direction: Direction,
})
export type Port = z.infer<typeof Port>

// 取り込み元。version は覚えている版番号、latest_version は相手のいまの版番号
export const Source = z.object({
  id: z.int(),
  version: z.int(),
  latest_version: z.int(),
  has_update: z.boolean(),
  // 取り込み元が、アプリが用意する汎用の定義か（持ち主は出さない）
  generic: z.boolean(),
})
export type Source = z.infer<typeof Source>

// 公開の状態（設計書 5.16「定義の公開」）。持ち主にだけ来る（探すの結果と、ほかの人の定義には無い）
export const PUBLISH_STATES = ['private', 'pending', 'published', 'rejected', 'held'] as const
export const PublishState = z.enum(PUBLISH_STATES)
export type PublishState = z.infer<typeof PublishState>
export const Publish = z.object({ state: PublishState, reason: z.nullable(z.string()) })
export type Publish = z.infer<typeof Publish>

export const Summary = z.object({
  id: z.int(),
  kind: Kind,
  maker: z.string(),
  model: z.string(),
  name: z.string(),
  port_count: z.int(),
  version: z.int(),
  updated_at: z.string(),
  import_count: z.int(),
  mine: z.boolean(),
  // アプリが用意する汎用の定義か（持ち主は出さない）
  generic: z.boolean(),
  hidden: z.boolean(),
  source: z.nullable(Source),
  my_copy_ids: z.array(z.int()),
  publish: z.optional(Publish),
})
export type Summary = z.infer<typeof Summary>

// 自分の定義の写し（持ち主にだけ見える）
export const Copy = z.object({
  id: z.int(),
  version: z.int(),
  port_count: z.int(),
  updated_at: z.string(),
})
export type Copy = z.infer<typeof Copy>

export const Detail = z.extend(z.omit(Summary, { port_count: true }), {
  purchase_url: z.nullable(z.string()),
  manual_url: z.nullable(z.string()),
  memo: z.string(),
  width_cm: z.nullable(z.number()),
  depth_cm: z.nullable(z.number()),
  height_cm: z.nullable(z.number()),
  cable_length_cm: z.nullable(z.number()),
  ports: z.array(Port),
  copies: z.array(Copy),
  // 自分の定義の実物の数。ほかの人の定義では null
  item_count: z.nullable(z.int()),
})
export type Detail = z.infer<typeof Detail>

// 登録・変更で送る値。port_key は、いまあるポートを残すときだけ付ける（新しいポートには付けない）
export type PortInput = { port_key?: string; label: string; shape: string; gender: string; standard: string; direction: Direction }

export type DefinitionInput = {
  kind: Kind
  maker: string
  model: string
  name: string
  purchase_url: string | null
  manual_url: string | null
  memo: string
  width_cm: number | null
  depth_cm: number | null
  height_cm: number | null
  cable_length_cm: number | null
  ports: PortInput[]
}

// 差分（サーバの DefinitionDiff::between と同じ形）。field は DefinitionInput::FIELDS のどれか。
// 値は、文字列、数値、null のどれか
const DiffValue = z.nullable(z.union([z.string(), z.number()]))
export const Diff = z.object({
  fields: z.array(z.object({ field: z.string(), mine: DiffValue, other: DiffValue })),
  ports: z.object({
    added: z.array(Port),
    changed: z.array(z.object({ port_key: z.string(), mine: Port, other: Port })),
    missing: z.array(z.object({ port: Port, in_use: z.boolean() })),
  }),
  matched: z.int(),
  empty: z.boolean(),
})
export type Diff = z.infer<typeof Diff>

// GET /definitions/{id}/diff?other= の応答。相手については、持ち主を示すものを含まない
export const DiffResponse = z.object({
  mine: z.object({ id: z.int(), version: z.int() }),
  other: z.object({ id: z.int(), version: z.int(), kind: Kind, maker: z.string(), model: z.string(), name: z.string() }),
  is_source: z.boolean(),
  diff: Diff,
})
export type DiffResponse = z.infer<typeof DiffResponse>

// POST /definitions/{id}/merge の本文。4 つのリストは、選んだ欄の名前とポートのキー
export type MergeBody = {
  version: number
  other_id: number
  other_version: number
  fields: string[]
  add_ports: string[]
  update_ports: string[]
  remove_ports: string[]
}
