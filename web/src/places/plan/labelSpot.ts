// 配置図の線のラベルの置き場所（図の座標、px）。React に頼らない、ただの関数。
// 線の中ほどに置き、そこが箱や名前に重なるなら、線に沿って、または線の横へずらした所のうち、重ならない近い所を選ぶ。
// どこも重なるなら、中ほどのまま（ラベルは箱より上に重ねるので、隠れはしない）

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// 線に沿った位置（0〜1。0.5 が中ほど）と、線の横へのずらし（ラベルの高さの何個分か）
const ALONG = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]
const ACROSS = [0, 1, -1, 2, -2, 3, -3]

export function labelSpot(a: Point, b: Point, size: { width: number; height: number }, obstacles: Rect[]): Point {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  // 線の横の向き（長さ 0 の線は、上下にずらす）
  const nx = len === 0 ? 0 : -dy / len
  const ny = len === 0 ? 1 : dx / len
  const step = size.height + 4
  const mid = { x: a.x + dx / 2, y: a.y + dy / 2 }

  const candidates: { p: Point; cost: number }[] = []
  for (const t of ALONG) {
    for (const k of ACROSS) {
      candidates.push({
        p: { x: a.x + dx * t + nx * k * step, y: a.y + dy * t + ny * k * step },
        cost: Math.abs(t - 0.5) * len + Math.abs(k) * step,
      })
    }
  }
  candidates.sort((p, q) => p.cost - q.cost)
  for (const { p } of candidates) {
    const rect = { x: p.x - size.width / 2, y: p.y - size.height / 2, width: size.width, height: size.height }
    if (!obstacles.some((o) => overlaps(rect, o))) return p
  }
  return mid
}
