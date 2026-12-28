// 線の通り道。React Flow に頼らない、純粋な関数。
// sameSideRoute は、両端が同じ側の端子（右と右、左と左）の線。oppositeSideRoute は、両端が反対側の端子の線（ファイルの後半）。
// 線は全部、縦と横の線分で描き、角は弧で丸める（roundedPath）。
// 同じ側の線を内側へ回り込ませると、相手の箱の下をくぐって、反対の側の端子につないだように見える。
// そこで、両方の箱の外側に縦の通り道を取り、横の線分が相手の箱（や、両端以外の箱）を通るときは、その箱の上か下を回る。
// 線は箱の下に描かれるので、横の線分が 3 つ目の箱の端子の行の高さを通ると、その箱の端子につながって見える。
// そのため、両端以外の箱（obstacles）も、横の線分だけは避ける（縦の線分が重なるのは、端子につながって見えないので許す）

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Side = 'left' | 'right'
// ラベルを、点のどちら側に置くか。left / right は点の左か右（縦の中ほどを点に合わせる）、
// above / below は点の上か下（横の中ほどを点に合わせる）、center は点が中心
export type LabelSide = Side | 'above' | 'below' | 'center'

export type Route = {
  points: Point[]
  // SVG の path（M x y L x y …）
  path: string
  // ラベルを置く点。ラベルは、この点から labelSide の向きに置く
  labelX: number
  labelY: number
  labelSide: LabelSide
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

// 小数 2 桁までに丸める（-0 は 0）
const num = (v: number) => String(Math.round(v * 100) / 100 + 0)

// 折れ線（縦と横の線分）の角を、半径 radius の弧（2 次のベジェ。角の点が制御点）で丸めた SVG の path。
// 隣り合う 2 つの線分の、短いほうの半分より大きな半径にはしない（弧が入らなければ小さくする）。
// 同じ点の続きと、一直線の 3 点では、弧を入れない。点が 2 つなら、まっすぐ
export function roundedPath(points: Point[], radius = 8): string {
  const pts = points.filter((p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y)
  if (pts.length === 0) return ''
  let d = `M ${num(pts[0].x)} ${num(pts[0].y)}`
  for (let i = 1; i < pts.length; i++) {
    const cur = pts[i]
    const prev = pts[i - 1]
    const next = pts[i + 1]
    const straight = !next || (prev.x === cur.x && cur.x === next.x) || (prev.y === cur.y && cur.y === next.y)
    if (straight) {
      d += ` L ${num(cur.x)} ${num(cur.y)}`
      continue
    }
    const len1 = Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y)
    const len2 = Math.abs(next.x - cur.x) + Math.abs(next.y - cur.y)
    const r = Math.min(radius, len1 / 2, len2 / 2)
    const ux = Math.sign(cur.x - prev.x)
    const uy = Math.sign(cur.y - prev.y)
    const vx = Math.sign(next.x - cur.x)
    const vy = Math.sign(next.y - cur.y)
    d += ` L ${num(cur.x - ux * r)} ${num(cur.y - uy * r)} Q ${num(cur.x)} ${num(cur.y)} ${num(cur.x + vx * r)} ${num(cur.y + vy * r)}`
  }
  return d
}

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
    path: roundedPath(points),
    labelX: flip ? -r.channel : r.channel,
    labelY: (r.y0 + r.y1) / 2,
    labelSide: side,
  }
}

// ---- 両端が反対側の端子の線（出力 → 入力、入力 → 出力）
// ふだんは stepRoute（1 度だけ折れる線）で描く。ただ、線は箱の下に描かれるので、それが間の箱を通ると、線がその箱を貫き、
// その箱の端子につながって見える（ラベルも箱の下に隠れる）。右の箱の出力から左の箱の入力へ戻る向きでは、
// 線が両端の箱そのものをくぐる。そのときだけ、箱の外を回る折れ線にする。
// 折れ線は、端子から外へ少し出て、箱（12 px の余白つき）を通らない縦と横の線分でつなぐ。
// 縦と横の線を引ける位置は、箱の縁から 12 px、24 px（間の箱の左右は 48 px も）の所。その上で、長さと曲がる回数が少なく、
// 間の箱のすぐ近くを通らない道を選ぶ（たいていは、間の箱の上か下の空いているほうを回る形になる）

// 箱からの余白（線は、この内側を通らない）
const MARGIN = 12
// 曲がるごとに足す長さ（曲がる回数の少ない道を選ぶため）
const BEND = 60
// ラベルの大きさの見込み（CSS の .line-label の max-width 12rem。高さは、2〜3 行の分）。描く前は測れないので、
// この大きさで、箱と重ならない場所を探す
export const LABEL_SIZE = { width: 192, height: 48 }
// ラベルと線のすき間
const LABEL_GAP = 4

const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m })
const sameRect = (p: Rect, q: Rect) => p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height
const overlaps = (p: Rect, q: Rect) => p.x < right(q) && right(p) > q.x && p.y < bottom(q) && bottom(p) > q.y

// 縦か横の線分が、箱の内側を通るか（縁をなぞるのは通らないとする）
function hits(p: Point, q: Point, r: Rect): boolean {
  return Math.min(p.x, q.x) < right(r) && Math.max(p.x, q.x) > r.x && Math.min(p.y, q.y) < bottom(r) && Math.max(p.y, q.y) > r.y
}

// 反対側の端子の、ふつうの通り道。両端の中ほどの x で、1 度だけ縦に折れる（高さが同じなら、まっすぐ）。
// ラベルは、縦の線分の中ほどの右（まっすぐなら、線の中ほどの上）。縦の線分の右に、ラベルの幅の余地が無い（相手の箱に隠れる）ときは、
// 縦の線分の中ほどに重ねる（ラベルの地が線を隠す）
export function stepRoute(s: Point, t: Point): Route {
  if (s.y === t.y) {
    return { points: [s, t], path: roundedPath([s, t]), labelX: (s.x + t.x) / 2, labelY: s.y - LABEL_GAP, labelSide: 'above' }
  }
  const x = (s.x + t.x) / 2
  const points = [s, { x, y: s.y }, { x, y: t.y }, t]
  const room = Math.abs(t.x - s.x) / 2 >= LABEL_SIZE.width + LABEL_GAP
  const labelY = (s.y + t.y) / 2
  return room
    ? { points, path: roundedPath(points), labelX: x + LABEL_GAP, labelY, labelSide: 'right' }
    : { points, path: roundedPath(points), labelX: x, labelY, labelSide: 'center' }
}

// stepRoute が、両端の箱か、ほかの箱（余白つき）の内側を通るか
function stepBlocked(s: Point, t: Point, a: Rect, b: Rect, walls: Rect[]): boolean {
  const points = stepRoute(s, t).points
  const boxes = [grow(a, -1), grow(b, -1), ...walls]
  return points.some((p, i) => i > 0 && boxes.some((r) => hits(points[i - 1], p, r)))
}

// 小さな二分ヒープ（費用の小さい順に取り出す）
class Heap {
  private items: { cost: number; state: number }[] = []
  get size() {
    return this.items.length
  }
  push(cost: number, state: number) {
    const a = this.items
    a.push({ cost, state })
    let i = a.length - 1
    while (i > 0) {
      const up = (i - 1) >> 1
      if (a[up].cost <= a[i].cost) break
      ;[a[up], a[i]] = [a[i], a[up]]
      i = up
    }
  }
  pop(): { cost: number; state: number } {
    const a = this.items
    const top = a[0]
    const last = a.pop()!
    if (a.length > 0) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < a.length && a[l].cost < a[m].cost) m = l
        if (r < a.length && a[r].cost < a[m].cost) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]
        i = m
      }
    }
    return top
  }
}

// 向き（0 右、1 左、2 下、3 上）
const DX = [1, -1, 0, 0]
const DY = [0, 0, 1, -1]
const reverse = (d: number) => d ^ 1

// 間の箱のまわりの、避けたい所（通れるが、長さを NEAR 倍に数える）。端子のある左右は 48 px、上下は 24 px まで。
// 線が、間の箱の端子のすぐ横や、縁のすぐ近くを通ると、その箱の端子につながって見えやすいため
const NEAR = 3
const nearZone = (r: Rect): Rect => ({ x: r.x - 2 * GAP, y: r.y - GAP, width: r.width + 4 * GAP, height: r.height + 2 * GAP })

// S から T まで、箱（walls）を通らない縦と横の線分の道（S と T を含む点の並び）。S からは startDir の向きに出て、
// T には endDir の向きで入る（どちらも、逆向きには折り返さない）。道が無ければ null。
// 費用は、長さ（間の箱のまわりの避けたい所では NEAR 倍）と、曲がるごとの BEND。
// 線を引ける位置は、箱の縁から 12 px と 24 px（間の箱は、左右の 48 px も）と、S と T を通る線
// 線を引ける位置は、bounds の中（縁を含む）だけ。道は bounds の外へ出ない。
// 調べた格子の点の数を stats.points に入れる
function gridPath(
  S: Point,
  T: Point,
  startDir: number,
  endDir: number,
  walls: Rect[],
  endBoxes: Rect[],
  others: Rect[],
  bounds: Rect,
  stats?: RouteStats,
): Point[] | null {
  const uniq = (v: number[], lo: number, hi: number) => [...new Set(v)].filter((p) => p >= lo && p <= hi).sort((p, q) => p - q)
  const boxes = [...endBoxes, ...others]
  const xs = uniq(
    [
      S.x,
      T.x,
      ...boxes.flatMap((r) => [r.x - GAP, r.x - MARGIN, right(r) + MARGIN, right(r) + GAP]),
      ...others.flatMap((r) => [r.x - 2 * GAP, right(r) + 2 * GAP]),
    ],
    bounds.x,
    right(bounds),
  )
  const ys = uniq([S.y, T.y, ...boxes.flatMap((r) => [r.y - GAP, r.y - MARGIN, bottom(r) + MARGIN, bottom(r) + GAP])], bounds.y, bottom(bounds))
  const zones = others.map(nearZone)
  const W = xs.length
  const H = ys.length
  if (stats) stats.points = W * H
  const at = (i: number, j: number): Point => ({ x: xs[i], y: ys[j] })
  // 状態の番号：(j * W + i) * 4 + 向き
  const si = xs.indexOf(S.x)
  const sj = ys.indexOf(S.y)
  const ti = xs.indexOf(T.x)
  const tj = ys.indexOf(T.y)
  // 着いた状態（T に、向き d で着いた後、t へ向かう向きに曲がり終えた）の番号。格子の状態の後に置く
  const DONE = W * H * 4
  // 状態ごとの、いまの最小の費用と、来た状態（-1 は無し）。数が多いので、Map ではなく型つきの配列で持つ
  const best = new Float64Array(DONE + 4).fill(Infinity)
  const from = new Int32Array(DONE + 4).fill(-1)
  const heap = new Heap()
  // A*：残りの長さ（曲がりを数えない）を足した順に調べる
  const guess = (i: number, j: number) => Math.abs(xs[i] - T.x) + Math.abs(ys[j] - T.y)
  const start = (sj * W + si) * 4 + startDir
  best[start] = 0
  heap.push(guess(si, sj), start)
  // 0 は、まだ調べていない
  const weights = new Float64Array(DONE)
  // 隣の点への線分（点の番号と向きで覚える）の、長さに掛ける数。箱を通るなら Infinity、避けたい所なら NEAR
  const weightOf = (i: number, j: number, d: number) => {
    const key = (j * W + i) * 4 + d
    let v = weights[key]
    if (v === 0) {
      const p = at(i, j)
      const q = at(i + DX[d], j + DY[d])
      v = walls.some((r) => hits(p, q, r)) ? Infinity : zones.some((r) => hits(p, q, r)) ? NEAR : 1
      weights[key] = v
      weights[((j + DY[d]) * W + i + DX[d]) * 4 + reverse(d)] = v
    }
    return v
  }
  const pointOf = (k: number) => at((k >> 2) % W, Math.floor((k >> 2) / W))
  while (heap.size > 0) {
    const { cost, state } = heap.pop()
    if (state >= DONE) {
      if (cost > best[state]) continue
      const points: Point[] = []
      for (let k = from[state]; k !== -1; k = from[k]) points.push(pointOf(k))
      return points.reverse()
    }
    const g = best[state]
    const d = state & 3
    const node = state >> 2
    const i = node % W
    const j = (node - i) / W
    if (cost > g + guess(i, j)) continue
    // T に着いた：t へ向かう向き（endDir）でなければ、曲がりの分を足す。逆向き（折り返し）では入らない
    if (i === ti && j === tj && d !== reverse(endDir)) {
      const done = DONE + d
      const g2 = g + (d === endDir ? 0 : BEND)
      if (g2 < best[done]) {
        best[done] = g2
        from[done] = state
        heap.push(g2, done)
      }
    }
    for (let d2 = 0; d2 < 4; d2++) {
      if (d2 === reverse(d)) continue
      const i2 = i + DX[d2]
      const j2 = j + DY[d2]
      if (i2 < 0 || i2 >= W || j2 < 0 || j2 >= H) continue
      const w = weightOf(i, j, d2)
      if (w === Infinity) continue
      const g2 = g + (Math.abs(xs[i2] - xs[i]) + Math.abs(ys[j2] - ys[j])) * w + (d2 === d ? 0 : BEND)
      const next = (j2 * W + i2) * 4 + d2
      if (g2 >= best[next]) continue
      best[next] = g2
      from[next] = state
      heap.push(g2 + guess(i2, j2), next)
    }
  }
  return null
}

// 同じ向きに続く点を除く（曲がる点だけを残す）
function corners(points: Point[]): Point[] {
  const out: Point[] = []
  for (const p of points) {
    if (out.length > 0 && out[out.length - 1].x === p.x && out[out.length - 1].y === p.y) continue
    if (out.length >= 2) {
      const [o, q] = [out[out.length - 2], out[out.length - 1]]
      if ((o.x === q.x && q.x === p.x) || (o.y === q.y && q.y === p.y)) out.pop()
    }
    out.push(p)
  }
  return out
}

// ラベル（見込みの大きさ）の長方形。点と labelSide から求める
export function labelRect(r: Route, size: { width: number; height: number } = LABEL_SIZE): Rect {
  const { labelX: x, labelY: y, labelSide } = r
  switch (labelSide) {
    case 'center':
      return { x: x - size.width / 2, y: y - size.height / 2, ...size }
    case 'above':
      return { x: x - size.width / 2, y: y - size.height, ...size }
    case 'below':
      return { x: x - size.width / 2, y, ...size }
    case 'left':
      return { x: x - size.width, y: y - size.height / 2, ...size }
    case 'right':
      return { x, y: y - size.height / 2, ...size }
  }
}

// ラベルの場所。端子から出る短い線分を除いた横の線分の、長い順に、中ほどの上か下に置いてみて、
// どの箱とも重ならない最初の場所。どこも重なるなら、いちばん長い線分の中ほど
function placeLabel(points: Point[], boxes: Rect[], preferAbove: boolean): Pick<Route, 'labelX' | 'labelY' | 'labelSide'> {
  const segments: { x: number; y: number; length: number; horizontal: boolean }[] = []
  for (let i = 2; i < points.length - 1; i++) {
    const [p, q] = [points[i - 1], points[i]]
    segments.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, length: Math.abs(p.x - q.x) + Math.abs(p.y - q.y), horizontal: p.y === q.y })
  }
  segments.sort((p, q) => Number(q.horizontal) - Number(p.horizontal) || q.length - p.length)
  const sides: LabelSide[] = preferAbove ? ['above', 'below'] : ['below', 'above']
  const at = (seg: (typeof segments)[number], side: LabelSide) => {
    if (seg.horizontal) return { labelX: seg.x, labelY: side === 'above' ? seg.y - LABEL_GAP : seg.y + LABEL_GAP, labelSide: side }
    const s: LabelSide = side === 'above' ? 'right' : 'left'
    return { labelX: s === 'right' ? seg.x + LABEL_GAP : seg.x - LABEL_GAP, labelY: seg.y, labelSide: s }
  }
  for (const seg of segments) {
    for (const side of sides) {
      const place = at(seg, side)
      const rect = labelRect({ points, path: '', ...place })
      if (!boxes.some((b) => overlaps(rect, b))) return place
    }
  }
  // 端子から出る短い線分しかない（ほとんど無い）ときは、道の真ん中の点
  const mid = segments[0] ?? { x: (points[0].x + points.at(-1)!.x) / 2, y: points[0].y, length: 0, horizontal: true }
  return at(mid, sides[0])
}

// ---- 見る範囲。箱を 1 つ動かすたびに、反対側の線は道を計算し直す。格子は箱の数の 2 乗で増えるので、
// 両端の近くの箱だけを見る。道を引ける範囲（routeBounds）は、両端の箱と両端の点を包む長方形を、上下左右に ROUTE_PAD 広げたもの。
// 道はこの外へ出ないので、この範囲と重なる箱だけを避ければ、どの箱も通らない。
// 見る範囲（routeArea）は、それをさらにラベルの届く分だけ広げたもの（ラベルが、範囲の外の箱と重ならないように）。
// 範囲の中で道が作れないとき（間の箱が、範囲の外まで続いている、など）は null で、stepRoute を使う

// 両端の箱と両端の点を包む長方形から、道を引ける範囲までの広さ。縦は、間の箱の上か下を回る分（箱 1 つと、そのまわりのすき間）。
// 横は、線を引ける位置（箱の縁から 48 px まで）と、少しのゆとり
const ROUTE_PAD = { x: 72, y: 240 }
// ラベルが、置いた点から届く広さ。横は、縦の線分の左右に置いたとき（ラベルの幅とすき間）、縦は、横の線分の上下に置いたとき
const LABEL_REACH = { x: LABEL_SIZE.width + LABEL_GAP, y: LABEL_SIZE.height + LABEL_GAP }

// 調べた量（テストで、重さの歯止めに使う）。obstacles は道に使った両端以外の箱の数、points は格子の点の数（道を探さなければ 0）
export type RouteStats = { obstacles: number; points: number }

function routeBounds(s: Point, t: Point, a: Rect, b: Rect): Rect {
  const ends = { x: Math.min(s.x, t.x), y: Math.min(s.y, t.y), width: Math.abs(s.x - t.x), height: Math.abs(s.y - t.y) }
  const r = union(union(a, b), ends)
  return { x: r.x - ROUTE_PAD.x, y: r.y - ROUTE_PAD.y, width: r.width + 2 * ROUTE_PAD.x, height: r.height + 2 * ROUTE_PAD.y }
}

// 反対側の線が見る範囲。この範囲と重ならない箱は、道にもラベルの場所にも関わらない（CableEdge.tsx は、この範囲の箱だけを渡す）
export function routeArea(s: Point, t: Point, a: Rect, b: Rect): Rect {
  const r = routeBounds(s, t, a, b)
  return { x: r.x - LABEL_REACH.x, y: r.y - LABEL_REACH.y, width: r.width + 2 * LABEL_REACH.x, height: r.height + 2 * LABEL_REACH.y }
}

// 両端が反対側の端子の線。a は s の箱、b は t の箱、obstacles は両端以外の箱（見る範囲の外の箱は、ここで除く）。
// stepRoute が、どの箱も通らなければ null（stepRoute を使う）。
// 通るなら、どの箱（余白つき）とも交わらない折れ線と、箱と重ならないラベルの場所（LABEL_SIZE の見込みで）を返す。
// 道が作れない（端子のすぐ外に別の箱がある、範囲の中では回れない、など）ときも null
export function oppositeSideRoute(s: Point, t: Point, a: Rect, b: Rect, allObstacles: Rect[], stats?: RouteStats): Route | null {
  // 端子が箱の右の縁にあれば右へ出る（1）、左の縁なら左へ出る（-1）
  const sDir = s.x >= a.x + a.width / 2 ? 1 : -1
  const tDir = t.x >= b.x + b.width / 2 ? 1 : -1
  const area = routeArea(s, t, a, b)
  const bounds = routeBounds(s, t, a, b)
  // ラベルの場所に関わる箱（見る範囲と重なるもの）と、道に関わる箱（避けたい所が、道を引ける範囲と重なるもの）
  const nearby = allObstacles.filter((r) => overlaps(r, area))
  const obstacles = nearby.filter((r) => overlaps(nearZone(r), bounds))
  if (stats) {
    stats.obstacles = obstacles.length
    stats.points = 0
  }
  const walls = obstacles.map((r) => grow(r, MARGIN))
  if (!stepBlocked(s, t, a, b, walls)) return null

  // 端子から外へ出た点（両端の箱の余白の外）
  const S = { x: sDir > 0 ? Math.max(s.x + MARGIN, right(a) + MARGIN) : Math.min(s.x - MARGIN, a.x - MARGIN), y: s.y }
  const T = { x: tDir > 0 ? Math.max(t.x + MARGIN, right(b) + MARGIN) : Math.min(t.x - MARGIN, b.x - MARGIN), y: t.y }
  const one = sameRect(a, b)
  const wa = grow(a, MARGIN)
  const wb = grow(b, MARGIN)
  // 端子から出る短い線分は、自分の箱の余白には入る。それ以外の箱は通らない
  const stubWallsS = one ? walls : [...walls, wb]
  const stubWallsT = one ? walls : [...walls, wa]
  if (stubWallsS.some((r) => hits(s, S, r)) || stubWallsT.some((r) => hits(T, t, r))) return null
  const all = one ? [wa, ...walls] : [wa, wb, ...walls]
  // 出る向き：右へ出るなら 0（右）、左へなら 1。T へは、t へ向かう向き（右の縁の端子なら左向き）で入る
  const path = gridPath(S, T, sDir > 0 ? 0 : 1, tDir > 0 ? 1 : 0, all, one ? [a] : [a, b], obstacles, bounds, stats)
  if (path === null) return null
  const points = corners([s, ...path, t])
  const ys = points.map((p) => p.y)
  // 上を回ったなら、ラベルも上に（回った先は、箱から離れている）
  const preferAbove = Math.min(...ys) < Math.min(s.y, t.y) || Math.max(...ys) <= Math.max(s.y, t.y)
  return {
    points,
    path: roundedPath(points),
    ...placeLabel(points, one ? [a, ...nearby] : [a, b, ...nearby], preferAbove),
  }
}

// ---- 重なる線を、自動でずらす（車線）
// 同じ 2 つの箱の間の線は、同じ所で縦に折れて重なる。そこで、線ごとに、いちばん長い縦の線分（mainVertical）を取り出し、
// x が近くて y の範囲が重なるものを組にして（lanes）、組の中で少しずつ左右へずらす（shiftRoute）

// 縦の線分。points[index] と points[index + 1] が、その線分（y0 <= y1）。
// top は、上の端で横の線分がどちらへ出るか（−1 は左へ、1 は右へ）。車線の並びを決めるのに使う
export type Vertical = { index: number; x: number; y0: number; y1: number; top: -1 | 1 }

// いちばん長い縦の線分（同じ長さなら先のもの）。両端の点に触れる線分（端子から直に縦へ出るもの。動かすと端子から離れる）と、
// 長さ 0 のものは数えない。無ければ null。
// top は、上の端の点の、縦の線分でない側の隣の点の x が小さければ −1（左へ出る）。隣が無い・同じ x なら 1
export function mainVertical(points: Point[]): Vertical | null {
  let best: Vertical | null = null
  for (let i = 1; i + 2 < points.length; i++) {
    const p = points[i]
    const q = points[i + 1]
    if (p.x !== q.x || p.y === q.y) continue
    const y0 = Math.min(p.y, q.y)
    const y1 = Math.max(p.y, q.y)
    if (best && y1 - y0 <= best.y1 - best.y0) continue
    const beside = p.y < q.y ? points[i - 1] : points[i + 2]
    const top = beside !== undefined && beside.x < p.x ? -1 : 1
    best = { index: i, x: p.x, y0, y1, top }
  }
  return best
}

// mainVertical の線分の x を dx だけ動かす（前後の横の線分が伸び縮みする）。ラベルも dx だけ動かす。
// dx が 0、または縦の線分が無ければ、同じ route を返す
export function shiftRoute(route: Route, dx: number): Route {
  if (dx === 0) return route
  const v = mainVertical(route.points)
  if (!v) return route
  const points = route.points.map((p, i) => (i === v.index || i === v.index + 1 ? { x: p.x + dx, y: p.y } : p))
  return { ...route, points, path: roundedPath(points), labelX: route.labelX + dx }
}

// 車線の幅（ずらす間隔）
export const LANE_STEP = 8

// 縦の線分を組にして、線ごとのずらす量を返す。x の差が LANE_STEP より小さく、y の範囲が重なるものを、同じ組にする
// （つながりは、たどって広げる）。組の中は、top * y0 の小さい順（同じなら key の順）に、左の車線から並べ、
// 真ん中を 0 にして LANE_STEP ずつ離す。1 本だけの組は 0。
// 上の端で左から来る線（top −1）は、上にあるほど右の車線、右へ出る線（top 1）は、上にあるほど左の車線になる。
// こうすると、同じ 2 つの箱の間の平行な線も、同じ側を回り込む入れ子の線も、交わらない
export function lanes(entries: { key: string; x: number; y0: number; y1: number; top: -1 | 1 }[]): Map<string, number> {
  const sorted = [...entries].sort((a, b) => a.top * a.y0 - b.top * b.y0 || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  const parent = sorted.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]
      const b = sorted[j]
      if (Math.abs(a.x - b.x) < LANE_STEP && a.y0 < b.y1 && b.y0 < a.y1) parent[find(j)] = find(i)
    }
  }
  const groups = new Map<number, string[]>()
  sorted.forEach((e, i) => {
    const root = find(i)
    groups.set(root, [...(groups.get(root) ?? []), e.key])
  })
  const out = new Map<string, number>()
  for (const keys of groups.values()) {
    keys.forEach((key, i) => out.set(key, (i - (keys.length - 1) / 2) * LANE_STEP))
  }
  return out
}

// 角の半径（roundedPath の既定）
const CORNER = 8

// 自動の車線（lanes のずらす量）を、横の線分が逆を向かない分までに抑える。
// mainVertical の線分の前後の横の線分のうち、ずらすと縮むほう（隣の点が、ずらす向きにある）の長さから、
// 角の半径を引いた分まで（0 より小さければ 0）。伸びるほうには抑えない。縦の線分が無ければ、そのまま。
// 利用者が引っ張ったずれ（Line.shift）には使わない（利用者が決めた位置）
export function clampLane(points: Point[], lane: number): number {
  if (lane === 0) return lane
  const v = mainVertical(points)
  if (!v) return lane
  let limit = Infinity
  for (const n of [points[v.index - 1], points[v.index + 2]]) {
    const d = n.x - v.x
    if (Math.sign(d) === Math.sign(lane)) limit = Math.min(limit, Math.max(0, Math.abs(d) - CORNER))
  }
  return Math.sign(lane) * Math.min(Math.abs(lane), limit) || 0
}

// 線のハンドルの当たりの大きさ（四角の 1 辺）
export const HANDLE_SIZE = 44

// 線のハンドルを置く所。縦の線分（x、y0〜y1）の上で、中ほどにいちばん近く、当たり（1 辺 size の四角。図の座標）が
// avoid の箱（線の端を掴む所の当たり、ラベル）と重ならない所。どこでも重なるなら null
export function handleSpot(v: { x: number; y0: number; y1: number }, avoid: Rect[], size = HANDLE_SIZE): Point | null {
  const mid = (v.y0 + v.y1) / 2
  const h = size / 2
  const clear = (y: number) => avoid.every((r) => !overlaps({ x: v.x - h, y: y - h, width: size, height: size }, r))
  if (clear(mid)) return { x: v.x, y: mid }
  // 中ほどから上下へ 2 px ずつ探す
  for (let d = 2; d <= (v.y1 - v.y0) / 2; d += 2) {
    if (clear(mid - d)) return { x: v.x, y: mid - d }
    if (clear(mid + d)) return { x: v.x, y: mid + d }
  }
  return null
}
