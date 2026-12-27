// 配置図のモデル。graph から、部屋・家具・置いた実物・線を作る。React にも React Flow にも頼らない、ただの関数だけを置く。
// 位置はどれも部屋の左上を原点とした cm（右が x、下が y）。家具は左上の角、実物は中心。
// 図（React Flow）に渡すときだけ px に直す。cm と px の変換は、このファイルの中だけで行う
import { itemTitle } from '../diagram/labels'
import { allLines } from '../diagram/model'
import { dimmed, type Family } from '../families'
import type { Furniture, Graph, GraphDefinition, Item, Room, Rotation } from '../types'
import { distanceCm, isShort } from './lengths'

// 図の倍率（1 cm を 2 px）と、大きさの分からない実物の丸の直径（cm）
// 図の上の位置（px）。React Flow の XYPosition と同じ形
export type XYPosition = { x: number; y: number }

export const PX_PER_CM = 2
export const MARK_CM = 20

export const toPx = (cm: number): number => cm * PX_PER_CM
// px → cm の整数（-0 は 0）。toCm(toPx(n)) === n
export const toCm = (px: number): number => Math.round(px / PX_PER_CM) || 0

export type Footprint = { shape: 'rect'; width_cm: number; depth_cm: number } | { shape: 'mark'; width_cm: 20; depth_cm: 20 }

// 実物を描く大きさ。定義の幅と奥行きの両方があれば長方形（向きが 90・270 なら入れ替える）、無ければ丸
export function footprint(item: Item, def: GraphDefinition): Footprint {
  if (def.width_cm === null || def.depth_cm === null) return { shape: 'mark', width_cm: MARK_CM, depth_cm: MARK_CM }
  const turned = item.rotation === 90 || item.rotation === 270
  return turned
    ? { shape: 'rect', width_cm: def.depth_cm, depth_cm: def.width_cm }
    : { shape: 'rect', width_cm: def.width_cm, depth_cm: def.depth_cm }
}

// 実物の中心（cm）→ React Flow の箱の左上（px）
export function itemNodePosition(x_cm: number, y_cm: number, fp: Footprint): XYPosition {
  return { x: toPx(x_cm) - toPx(fp.width_cm) / 2, y: toPx(y_cm) - toPx(fp.depth_cm) / 2 }
}

// React Flow の箱の左上（px）→ 実物の中心（cm の整数）
export function itemCenterCm(pos: XYPosition, fp: Footprint): { x_cm: number; y_cm: number } {
  return { x_cm: toCm(pos.x + toPx(fp.width_cm) / 2), y_cm: toCm(pos.y + toPx(fp.depth_cm) / 2) }
}

// 家具の左上（cm）⇔ React Flow の箱の左上（px）
export function furnitureNodePosition(f: Pick<Furniture, 'x_cm' | 'y_cm'>): XYPosition {
  return { x: toPx(f.x_cm), y: toPx(f.y_cm) }
}
export function furnitureCm(pos: XYPosition): { x_cm: number; y_cm: number } {
  return { x_cm: toCm(pos.x), y_cm: toCm(pos.y) }
}

// 点（実物の中心）が中にある家具。縁の上は中。重なっていれば面積の小さいほう、同じ面積なら id の大きいほう
export function furnitureUnder(x_cm: number, y_cm: number, furniture: Furniture[]): Furniture | null {
  let found: Furniture | null = null
  for (const f of furniture) {
    if (x_cm < f.x_cm || x_cm > f.x_cm + f.width_cm || y_cm < f.y_cm || y_cm > f.y_cm + f.depth_cm) continue
    if (found === null) {
      found = f
      continue
    }
    const area = f.width_cm * f.depth_cm
    const foundArea = found.width_cm * found.depth_cm
    if (area < foundArea || (area === foundArea && f.id > found.id)) found = f
  }
  return found
}

// その家具に乗っている実物（中心が、その家具の上にあり、もっと小さい家具の上ではない）
export function carried(f: Furniture, items: Item[], all: Furniture[]): Item[] {
  return items.filter((i) => i.plan_x_cm !== null && i.plan_y_cm !== null && furnitureUnder(i.plan_x_cm, i.plan_y_cm, all)?.id === f.id)
}

// 実物の中心を、部屋の中に収める（(0, 0) と (幅, 奥行き) は通る）
export function clampToRoom(x_cm: number, y_cm: number, room: Room): { x_cm: number; y_cm: number } {
  return { x_cm: Math.min(room.width_cm, Math.max(0, x_cm)), y_cm: Math.min(room.depth_cm, Math.max(0, y_cm)) }
}

// dim：種類で絞っているとき、その仲間の端子を持たず、見えている線の端でもない（薄く描く。消さない）
export type PlacedItem = { item: Item; title: string; footprint: Footprint; on: Furniture | null; dim: boolean }
// この部屋に置いていない機器とアダプタ。ほかの部屋にあれば、その部屋の名前
export type PlanCandidate = { item: Item; title: string; roomName: string | null }
// 両端がこの部屋にある線。ケーブルをはさまない線は cableItemId、label、length_cm が null、short は false
export type PlanLink = {
  key: string
  fromItemId: number
  toItemId: number
  // 線にはさんだケーブル（一覧の行と、選んだ線の印に使う）
  cableItemId: number | null
  label: string | null
  distance_cm: number
  length_cm: number | null
  short: boolean
}
// 片方だけがこの部屋にある線（itemId がこの部屋の側）。相手は機器かアダプタ（相手がケーブルの線は入れない）
export type ElsewhereLink = { key: string; itemId: number; label: string | null; otherTitle: string; otherRoomName: string | null }

// only：種類で絞っている仲間（null はすべて）。絞っているとき、家具は薄く描く
export type Plan = {
  only: Family | null
  room: Room
  furniture: Furniture[]
  placed: PlacedItem[]
  unplaced: PlanCandidate[]
  links: PlanLink[]
  elsewhere: ElsewhereLink[]
}

function broken(message: string): never {
  throw new Error(`場所の内容が壊れています: ${message}`)
}

// graph のうち、1 つの部屋の分。線は、結線図と同じ 1 本の線（allLines。2 ポートのケーブルを 1 本にまとめる決まり）から作る。
// only（種類で絞る）を渡すと、線と「別の部屋へ」は、その仲間の線（Line.families）だけ。距離と「足りない」も、残った線の分だけ。
// 実物は消さず、その仲間の端子を持たず、見えている線の端でもないものに dim
export function toPlan(graph: Graph, roomId: number, only: Family | null = null): Plan {
  const room = graph.rooms.find((r) => r.id === roomId) ?? broken(`部屋 ${roomId} が無い`)
  const roomNames = new Map(graph.rooms.map((r) => [r.id, r.name]))
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  const defOf = (item: Item) => definitions.get(item.definition_id) ?? broken(`実物 ${item.id} の定義が無い`)
  const items = new Map(graph.items.map((i) => [i.id, i]))
  const furniture = graph.furniture.filter((f) => f.room_id === roomId)

  const placed: PlacedItem[] = []
  const unplaced: PlanCandidate[] = []
  for (const item of graph.items) {
    const def = defOf(item)
    if (def.kind === 'cable') continue
    const title = itemTitle(item, def)
    if (item.room_id === roomId && item.plan_x_cm !== null && item.plan_y_cm !== null) {
      placed.push({ item, title, footprint: footprint(item, def), on: furnitureUnder(item.plan_x_cm, item.plan_y_cm, furniture), dim: false })
    } else {
      unplaced.push({ item, title, roomName: item.room_id === null ? null : (roomNames.get(item.room_id) ?? null) })
    }
  }

  const here = new Map(placed.map((p) => [p.item.id, p.item]))
  const links: PlanLink[] = []
  const elsewhere: ElsewhereLink[] = []
  for (const line of allLines(graph)) {
    if (only !== null && !line.families.includes(only)) continue
    const a = here.get(line.from.item_id)
    const b = here.get(line.to.item_id)
    const cable = line.cableItemId === null ? null : (items.get(line.cableItemId) ?? broken('ケーブル'))
    const label = cable ? line.label : null
    if (a && b) {
      const distance_cm = distanceCm(a, b)
      const length_cm = cable ? (cable.cable_length_cm ?? defOf(cable).cable_length_cm) : null
      links.push({ key: line.key, fromItemId: a.id, toItemId: b.id, cableItemId: line.cableItemId, label, distance_cm, length_cm, short: isShort(length_cm, distance_cm) })
    } else if (a || b) {
      const mine = (a ?? b)!
      const otherId = a ? line.to.item_id : line.from.item_id
      const other = items.get(otherId) ?? broken(`実物 ${otherId} が無い`)
      // 相手がケーブル（ケーブルどうしの鎖、片側だけつながったケーブル）の線は対象外（ケーブルは部屋に置けない）
      if (defOf(other).kind === 'cable') continue
      elsewhere.push({
        key: line.key,
        itemId: mine.id,
        label,
        otherTitle: itemTitle(other, defOf(other)),
        otherRoomName: other.room_id === null ? null : (roomNames.get(other.room_id) ?? null),
      })
    }
  }
  // 薄く描くのは、その仲間の端子を持たず、見えている線（「別の部屋へ」を含む）の端でもない実物（結線図と同じ決まり。families.ts の dimmed）
  if (only !== null) {
    const ends = new Set([...links.flatMap((l) => [l.fromItemId, l.toItemId]), ...elsewhere.map((e) => e.itemId)])
    for (const p of placed) p.dim = dimmed(only, defOf(p.item).ports.map((port) => port.shape), ends.has(p.item.id))
  }
  return { only, room, furniture, placed, unplaced, links, elsewhere }
}

// 新しく置く実物の中心：部屋の真ん中（cm の整数に丸める）
export function roomCenter(room: Room): { x_cm: number; y_cm: number } {
  return { x_cm: Math.round(room.width_cm / 2), y_cm: Math.round(room.depth_cm / 2) }
}

// 新しく足す家具の左上の角：真ん中 − 大きさの半分（整数に丸め、長方形の全体が部屋に収まるように詰める）
export function furnitureSpot(room: Room, width_cm: number, depth_cm: number): { x_cm: number; y_cm: number } {
  const fit = (size: number, room_cm: number) => Math.min(Math.max(0, room_cm - size), Math.max(0, Math.round((room_cm - size) / 2)))
  return { x_cm: fit(width_cm, room.width_cm), y_cm: fit(depth_cm, room.depth_cm) }
}

// 90 度回した向き（270 の次は 0）
export function turned(rotation: Rotation): Rotation {
  return ((rotation + 90) % 360) as Rotation
}

// 家具を回した結果（送る値）。家具は左上の角と大きさ、上の実物は中心と向き
export type RotatedFurniture = {
  furniture: { id: number; x_cm: number; y_cm: number; width_cm: number; depth_cm: number }
  items: { id: number; x_cm: number; y_cm: number; rotation: Rotation }[]
}

// 家具を、中心のまわりに時計回りに 90 度回す（設計書 5.7）。riders は、その家具の上の実物（carried で集めたもの）。
// 家具（左上 (fx, fy)、w × d）は、d × w になり、左上は (fx + trunc((w − d) / 2), fy + trunc((d − w) / 2))。
// 上の実物（中心 (ix, iy)）は、u = ix − fx、v = iy − fy として、中心が (fx' + d − v, fy' + u)、向きが 90 度進む。
// どれも整数のまま。4 回回すと、元の位置・大きさ・向きに戻る（幅と奥行きの差が奇数でも）
export function rotateFurniture(furniture: Furniture, riders: Item[]): RotatedFurniture {
  const { id, x_cm: fx, y_cm: fy, width_cm: w, depth_cm: d } = furniture
  const x_cm = fx + Math.trunc((w - d) / 2)
  const y_cm = fy + Math.trunc((d - w) / 2)
  return {
    furniture: { id, x_cm, y_cm, width_cm: d, depth_cm: w },
    items: riders.map((i) => {
      const u = (i.plan_x_cm ?? 0) - fx
      const v = (i.plan_y_cm ?? 0) - fy
      return { id: i.id, x_cm: x_cm + d - v, y_cm: y_cm + u, rotation: turned(i.rotation) }
    }),
  }
}

// 回した後の家具（長方形の全体）と、上の実物（中心）が、部屋に収まるか（サーバの検査と同じ決まり）
export function rotationFits(rotated: RotatedFurniture, room: Room): boolean {
  const f = rotated.furniture
  const furnitureFits = f.x_cm >= 0 && f.y_cm >= 0 && f.x_cm + f.width_cm <= room.width_cm && f.y_cm + f.depth_cm <= room.depth_cm
  return furnitureFits && rotated.items.every((i) => i.x_cm >= 0 && i.y_cm >= 0 && i.x_cm <= room.width_cm && i.y_cm <= room.depth_cm)
}
