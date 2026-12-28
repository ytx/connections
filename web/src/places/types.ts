import { z } from 'zod/mini'
import { Direction, Kind } from '../definitions/types'

// 場所、実物、結線の API の応答の形（サーバの api/src/Places のコントローラと同じ）。
// スキーマと型を同じ名前で書き出す（`Graph.safeParse(...)` と `type Graph`）

// 場所の型は placeTypes.ts（場所の一覧が、図のスキーマを読み込まないように分けてある）。これまでどおり、ここからも使える
export { Place } from './placeTypes'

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
  // 定義の大きさ（cm、小数 1 桁まで）。配置図で、実物を長方形で描くときに使う
  width_cm: z.nullable(z.number()),
  depth_cm: z.nullable(z.number()),
  height_cm: z.nullable(z.number()),
  ports: z.array(GraphPort),
})
export type GraphDefinition = z.infer<typeof GraphDefinition>

// 実物の向き（度）。90 と 270 では、幅と奥行きを入れ替えて描く
export const ROTATIONS = [0, 90, 180, 270] as const
export const Rotation = z.literal(ROTATIONS)
export type Rotation = z.infer<typeof Rotation>

// 実物。名前は任意（null なら定義の名前を出す）。結線図の上の位置は、図ごとに diagram_items が持つ。
// cable_length_cm は、ケーブルの実物ごとの長さの上書き（ケーブルでなければ、いつも null）。
// room_id は置いてある部屋（null は置いていない）。plan_x_cm、plan_y_cm は部屋の左上からの、実物の中心の位置（cm の整数）。
// 置いていないときは、位置と高さが null、向きが 0
export const Item = z.object({
  id: z.int(),
  definition_id: z.int(),
  name: z.nullable(z.string()),
  cable_length_cm: z.nullable(z.number()),
  room_id: z.nullable(z.int()),
  plan_x_cm: z.nullable(z.int()),
  plan_y_cm: z.nullable(z.int()),
  rotation: Rotation,
  // 床からの高さ（cm、小数 1 桁まで）
  height_cm: z.nullable(z.number()),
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

// 部屋。大きさは cm の整数（50〜5000）
export const Room = z.object({
  id: z.int(),
  name: z.string(),
  width_cm: z.int(),
  depth_cm: z.int(),
})
export type Room = z.infer<typeof Room>

// 家具。位置は部屋の左上からの、家具の左上の角（cm の整数）
export const Furniture = z.object({
  id: z.int(),
  room_id: z.int(),
  name: z.string(),
  x_cm: z.int(),
  y_cm: z.int(),
  width_cm: z.int(),
  depth_cm: z.int(),
})
export type Furniture = z.infer<typeof Furniture>

// 結線図（1 つの場所に何枚でも。20 枚まで）。graph では作った順（id の順）
export const GraphDiagram = z.object({ id: z.int(), name: z.string() })
export type GraphDiagram = z.infer<typeof GraphDiagram>

// 結線図に載っている実物と、その図の上の位置（図の座標。整数）。載っているかは、この行があるかで決める
export const DiagramItem = z.object({ diagram_id: z.int(), item_id: z.int(), x: z.int(), y: z.int() })
export type DiagramItem = z.infer<typeof DiagramItem>

// 結線図の線のずれ（図ごと・結線ごと。縦の線分を横にずらす量。図の座標。整数）。行が無い結線は 0
export const GraphDiagramLine = z.object({ diagram_id: z.int(), connection_id: z.int(), dx: z.int() })
export type GraphDiagramLine = z.infer<typeof GraphDiagramLine>

// GET /places/{id}/graph の応答。部屋は id の順、家具はその場所の全部の部屋の分（id の順）。
// 結線図は id の順、diagram_items は diagram_id、item_id の順、diagram_lines は diagram_id、connection_id の順
export const Graph = z.object({
  place: z.object({ id: z.int(), name: z.string() }),
  definitions: z.array(GraphDefinition),
  items: z.array(Item),
  connections: z.array(Connection),
  rooms: z.array(Room),
  furniture: z.array(Furniture),
  diagrams: z.array(GraphDiagram),
  diagram_items: z.array(DiagramItem),
  diagram_lines: z.array(GraphDiagramLine),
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

// ケーブルの線を直接つなぐに変えた応答。結線は 1 つ。消えたケーブルの実物の id（残ったときは null）
export const BypassResult = z.object({
  connections: z.array(Connection),
  removed_item_id: z.nullable(z.int()),
})
export type BypassResult = z.infer<typeof BypassResult>

// ---- 送る本文の型。サーバはキーの組がちょうど合うものだけを受けるので、誤った組み合わせを型で書けないようにする

// 実物を作る元の定義。自分の定義（definition_id）か、汎用・ほかの人の公開中の定義（catalog_definition_id。サーバが、自分の写しを
// 決めて（あれば使い、無ければ作る）、実物を作る。設計書 5.17）。サーバは片方のキーだけを受ける（もう片方を null で送ると 422）
export type DefinitionPick = { definition_id: number; catalog_definition_id?: never } | { catalog_definition_id: number; definition_id?: never }

// 送る本文に、片方のキーだけを書き出す
export function pickBody(pick: DefinitionPick): { definition_id: number } | { catalog_definition_id: number } {
  return pick.catalog_definition_id !== undefined ? { catalog_definition_id: pick.catalog_definition_id } : { definition_id: pick.definition_id }
}

// 実物を置く。名前と長さは省くと null。x、y は、開いている結線図の上の位置
export type NewItem = DefinitionPick & {
  x: number
  y: number
  name?: string | null
  cable_length_cm?: number | null
}

// 実物を変える。サーバは両方のキーを求める（変えない欄も、いまの値で送る）
export type ItemUpdate = { name: string | null; cable_length_cm: number | null }

// 結線図の上の位置（載せる、位置の保存）
export type Position = { id: number; x: number; y: number }

// 結線のはさみ方。直接（null）、置いてあるケーブル、ケーブルの定義から新しく作る（その位置に置く）、
// 自動（サーバが、合う汎用のケーブルを選んではさむ。ケーブルが入れば、その位置に置く。無ければ直接）
export type ViaItem = { item_id: number; definition_id?: never; x?: never; y?: never; auto?: never }
export type ViaNew = { definition_id: number; x: number; y: number; item_id?: never; auto?: never }
export type ViaAuto = { auto: true; x: number; y: number; item_id?: never; definition_id?: never }
export type Via = null | ViaItem | ViaNew | ViaAuto

export type ConnectInput = { a: End; b: End; via: Via }

// ケーブルを替える相手。置いてあるケーブルか、ケーブルの定義から新しく作る
export type SwapWith = { item_id: number; definition_id?: never } | { definition_id: number; item_id?: never }

// 部屋を作る・変える。3 つとも送る
export type RoomInput = { name: string; width_cm: number; depth_cm: number }

// 家具を置く（位置つき）
export type NewFurniture = { name: string; x_cm: number; y_cm: number; width_cm: number; depth_cm: number }

// 家具を変える（位置は送らない。動かすのは saveRoomLayout）
export type FurnitureUpdate = { name: string; width_cm: number; depth_cm: number; x_cm?: never; y_cm?: never }

// 実物を部屋に置く（5 つとも送る）か、外す（room_id: null だけ）
export type PlacementInput =
  | { room_id: null; x_cm?: never; y_cm?: never; rotation?: never; height_cm?: never }
  | { room_id: number; x_cm: number; y_cm: number; rotation: Rotation; height_cm: number | null }

// 部屋の中の位置を、まとめて保存する。家具は左上の角、実物は中心。
// 家具を回すときだけ、家具の大きさ（幅と奥行きの両方）と、実物の向きを足す
export type LayoutPosition = { id: number; x_cm: number; y_cm: number }
export type FurnitureLayout = LayoutPosition & { width_cm?: number; depth_cm?: number }
export type ItemLayout = LayoutPosition & { rotation?: Rotation }
export type RoomLayout = { furniture: FurnitureLayout[]; items: ItemLayout[] }
