// 両端が同じ側の端子（右と右、左と左）の線の通り道。React Flow に頼らない、純粋な関数。
// ベジェ曲線で描くと、相手の箱の下をくぐって回り込み、反対の側の端子につないだように見える。
// そこで、両方の箱の外側に縦の通り道を取り、横の線分が相手の箱（や、両端以外の箱）を通るときは、その箱の上か下を回る。
// 線は箱の下に描かれるので、横の線分が 3 つ目の箱の端子の行の高さを通ると、その箱の端子につながって見える。
// そのため、両端以外の箱（obstacles）も、横の線分だけは避ける（縦の線分が重なるのは、端子につながって見えないので許す）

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

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y }
}

// 横の線分（y、x0〜x1）が rects のどれかを通るなら、通る箱の全部を包む箱の上か下の高さ。通らなければ null。
// 回った先の高さで、また別の箱を通るなら、その箱も包んで回り直す
function detour(rects: Rect[], y: number, x0: number, x1: number, to: number): number | null {
  const hit = rects.filter((r) => blocks(r, y, x0, x1))
  if (hit.length === 0) return null
  let box = hit.reduce(union)
  let at = around(box, y, to)
  // 包む箱は、回るたびに 1 つ以上増えるので、rects の数だけ回せば終わる
  for (let i = 0; i < rects.length; i++) {
    const more = rects.filter((r) => blocks(r, at, x0, x1))
    if (more.length === 0) break
    box = more.reduce(union, box)
    at = around(box, y, to)
  }
  return at
}

// 右と右のときの点の並び。a は s の箱、b は t の箱
function rightRoute(
  s: Point,
  t: Point,
  a: Rect,
  b: Rect,
  obstacles: Rect[],
): { points: Point[]; channel: number; y0: number; y1: number } {
  const x = Math.max(right(a), right(b)) + GAP
  const head: Point[] = [s]
  let y0 = s.y
  const headAt = detour([b, ...obstacles], s.y, s.x, x, t.y)
  if (headAt !== null) {
    // s から右へ出ると箱を通る：少し出て、その箱の上か下へ回ってから、通り道へ
    const stub = s.x + GAP / 2
    y0 = headAt
    head.push({ x: stub, y: s.y }, { x: stub, y: y0 })
  }
  head.push({ x, y: y0 })
  const tail: Point[] = []
  let y1 = t.y
  const tailAt = detour([a, ...obstacles], t.y, t.x, x, s.y)
  if (tailAt !== null) {
    const stub = t.x + GAP / 2
    y1 = tailAt
    tail.push({ x, y: y1 }, { x: stub, y: y1 }, { x: stub, y: t.y })
  } else {
    tail.push({ x, y: t.y })
  }
  tail.push(t)
  return { points: [...head, ...tail], channel: x, y0, y1 }
}

// 横の線分が通りうる x の範囲。右なら、両端の箱の右の縁の小さいほうから、通り道まで（左は、その裏返し）。
// この範囲と x が重ならない箱は、通り道に関わらないので、obstacles に渡さなくてよい
export function corridor(side: Side, a: Rect, b: Rect): { x0: number; x1: number } {
  return side === 'right'
    ? { x0: Math.min(right(a), right(b)), x1: Math.max(right(a), right(b)) + GAP }
    : { x0: Math.min(a.x, b.x) - GAP, x1: Math.max(a.x, b.x) }
}

const mirrorPoint = (p: Point): Point => ({ x: -p.x, y: p.y })
const mirrorRect = (r: Rect): Rect => ({ ...r, x: -right(r) })

// obstacles は、両端以外の箱（横の線分が、その内側の高さを通らないようにする）
export function sameSideRoute(s: Point, t: Point, side: Side, a: Rect, b: Rect, obstacles: Rect[] = []): Route {
  // 左と左は、左右を入れ替えて右と右として求め、戻す
  const flip = side === 'left'
  const r = flip
    ? rightRoute(mirrorPoint(s), mirrorPoint(t), mirrorRect(a), mirrorRect(b), obstacles.map(mirrorRect))
    : rightRoute(s, t, a, b, obstacles)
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
