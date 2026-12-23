// 両端が同じ側の端子（右と右、左と左）の線の通り道。React Flow に頼らない、純粋な関数。
// ベジェ曲線で描くと、相手の箱の下をくぐって回り込み、反対の側の端子につないだように見える。
// そこで、両方の箱の外側に縦の通り道を取り、横の線分が相手の箱を通るときは、その箱の上か下を回る

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Side = 'left' | 'right'

export type Route = {
  points: Point[]
  // SVG の path（M x y L x y …）
  path: string
  // ラベルを置く点（縦の通り道の中ほど）。ラベルは、この点から外側（labelSide の向き）に置く
  labelX: number
  labelY: number
  labelSide: Side
}

// 箱からの離れ
const GAP = 24

const bottom = (r: Rect) => r.y + r.height
const right = (r: Rect) => r.x + r.width

// 横の線分（y、x0〜x1）が、箱（少し広げたもの）を通るか
function blocks(r: Rect, y: number, x0: number, x1: number): boolean {
  const m = GAP / 2
  return y > r.y - m && y < bottom(r) + m && Math.max(x0, x1) > r.x && Math.min(x0, x1) < right(r)
}

// 箱の上か下で、行き来の短いほうの高さ
function around(r: Rect, from: number, to: number): number {
  const above = r.y - GAP
  const below = bottom(r) + GAP
  return Math.abs(from - above) + Math.abs(above - to) <= Math.abs(from - below) + Math.abs(below - to) ? above : below
}

// 右と右のときの点の並び。a は s の箱、b は t の箱
function rightRoute(s: Point, t: Point, a: Rect, b: Rect): { points: Point[]; channel: number; y0: number; y1: number } {
  const x = Math.max(right(a), right(b)) + GAP
  const head: Point[] = [s]
  let y0 = s.y
  if (blocks(b, s.y, s.x, x)) {
    // s から右へ出ると b を通る：少し出て、b の上か下へ回ってから、通り道へ
    const stub = s.x + GAP / 2
    y0 = around(b, s.y, t.y)
    head.push({ x: stub, y: s.y }, { x: stub, y: y0 })
  }
  head.push({ x, y: y0 })
  const tail: Point[] = []
  let y1 = t.y
  if (blocks(a, t.y, t.x, x)) {
    const stub = t.x + GAP / 2
    y1 = around(a, t.y, s.y)
    tail.push({ x, y: y1 }, { x: stub, y: y1 }, { x: stub, y: t.y })
  } else {
    tail.push({ x, y: t.y })
  }
  tail.push(t)
  return { points: [...head, ...tail], channel: x, y0, y1 }
}

const mirrorPoint = (p: Point): Point => ({ x: -p.x, y: p.y })
const mirrorRect = (r: Rect): Rect => ({ ...r, x: -right(r) })

export function sameSideRoute(s: Point, t: Point, side: Side, a: Rect, b: Rect): Route {
  // 左と左は、左右を入れ替えて右と右として求め、戻す
  const flip = side === 'left'
  const r = flip
    ? rightRoute(mirrorPoint(s), mirrorPoint(t), mirrorRect(a), mirrorRect(b))
    : rightRoute(s, t, a, b)
  const points = (flip ? r.points.map(mirrorPoint) : r.points).filter(
    // 重なった点を除く（縦の通り道の長さが 0 のとき、など）
    (p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y,
  )
  return {
    points,
    path: points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' '),
    labelX: flip ? -r.channel : r.channel,
    labelY: (r.y0 + r.y1) / 2,
    labelSide: side,
  }
}
