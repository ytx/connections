// 実物を置く位置を決める、純粋な関数
import { MAX_COORD } from './model'

export type Rect = { x: number; y: number; width: number; height: number }
type Point = { x: number; y: number }

// 置く箱の大きさの見込み（まだ描いていないので、測れない）
const NEW_BOX = { width: 200, height: 110 }
// ずらす幅と、試す回数
const STEP = 40
const TRIES = 60
// 箱どうしのすき間
const GAP = 40

const coord = (v: number) => Math.min(MAX_COORD, Math.max(-MAX_COORD, Math.round(v))) || 0

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width + GAP && a.x + a.width + GAP > b.x && a.y < b.y + b.height + GAP && a.y + a.height + GAP > b.y

// 箱の中心が center に来る位置。ほかの箱と重なるときは、右下へ少しずつずらす（整数、±100000 の中）
export function placeNear(center: Point, taken: Rect[], size = NEW_BOX): Point {
  const start = { x: center.x - size.width / 2, y: center.y - size.height / 2 }
  for (let i = 0; i < TRIES; i++) {
    const p = { x: coord(start.x + STEP * i), y: coord(start.y + STEP * i) }
    if (!taken.some((r) => overlaps({ ...p, ...size }, r))) return p
  }
  return { x: coord(start.x), y: coord(start.y) }
}

// n 個の箱を、center のまわりに、ほかの箱とも互いにも重ならないように置く位置（並びの順）。
// 箱の数の平方根くらいの列の格子を、center を中心に置き、それぞれの升目の中心から placeNear で空いている所を探す
export function placeMany(center: Point, taken: Rect[], n: number, size = NEW_BOX): Point[] {
  const columns = Math.max(1, Math.ceil(Math.sqrt(n)))
  const rows = Math.ceil(n / columns)
  const stepX = size.width + GAP
  const stepY = size.height + GAP
  const placed: Point[] = []
  for (let i = 0; i < n; i++) {
    const cell = {
      x: center.x + ((i % columns) - (columns - 1) / 2) * stepX,
      y: center.y + (Math.floor(i / columns) - (rows - 1) / 2) * stepY,
    }
    placed.push(placeNear(cell, [...taken, ...placed.map((p) => ({ ...p, ...size }))], size))
  }
  return placed
}

// ケーブルの定義から新しく作る実物の位置。両端の箱の中ほど（線になるので見えないが、片方を外すと箱として現れる）
export function cableMidpoint(a: Point, b: Point): Point {
  return { x: coord((a.x + b.x) / 2), y: coord((a.y + b.y) / 2) }
}

// 見えている範囲（図の座標）。viewport は React Flow の移動と拡大（図の原点が画面の (x, y)、拡大 zoom）、
// width と height は図の枠の大きさ（画面の px）
export function visibleRect(viewport: { x: number; y: number; zoom: number }, width: number, height: number): Rect {
  const { x, y, zoom } = viewport
  return { x: -x / zoom, y: -y / zoom, width: width / zoom, height: height / zoom }
}

// inner の全体が outer の中にあるか（端に接するのは、中にある）
export function insideRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

// 箱の全部を囲む長方形（箱が無ければ null）
export function union(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null
  const x0 = Math.min(...rects.map((r) => r.x))
  const y0 = Math.min(...rects.map((r) => r.y))
  const x1 = Math.max(...rects.map((r) => r.x + r.width))
  const y1 = Math.max(...rects.map((r) => r.y + r.height))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
