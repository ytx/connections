import { describe, expect, test } from 'vitest'
import {
  clampLane,
  corridor,
  handleSpot,
  HANDLE_SIZE,
  labelRect,
  lanes,
  LANE_STEP,
  mainVertical,
  oppositeSideRoute,
  roundedPath,
  routeArea,
  sameSideRoute,
  shiftRoute,
  stepRoute,
  type Point,
  type Rect,
  type RouteStats,
} from './route'

// 線分（縦か横）が、箱の内側を通るか
function crosses(p: Point, q: Point, r: Rect): boolean {
  const [x0, x1] = [Math.min(p.x, q.x), Math.max(p.x, q.x)]
  const [y0, y1] = [Math.min(p.y, q.y), Math.max(p.y, q.y)]
  return x0 < r.x + r.width && x1 > r.x && y0 < r.y + r.height && y1 > r.y
}
function crossesAny(points: Point[], rects: Rect[]): boolean {
  for (let i = 1; i < points.length; i++) {
    // 端の点は箱の縁にあるので、最初と最後の線分は、縁から少し離れた点で調べる
    for (const r of rects) if (crosses(points[i - 1], points[i], shrink(r))) return true
  }
  return false
}
const shrink = (r: Rect): Rect => ({ x: r.x + 1, y: r.y + 1, width: r.width - 2, height: r.height - 2 })

// アダプタ（左）とゲーム機（右）。どちらも右の端子で、同じ高さ
const adapter: Rect = { x: 0, y: 280, width: 100, height: 70 }
const game: Rect = { x: 480, y: 300, width: 100, height: 70 }

describe('sameSideRoute', () => {
  test('右と右：箱の外側（右）を回り、相手の箱をくぐらない。ラベルは、両方の箱より右', () => {
    const s = { x: 100, y: 330 }
    const t = { x: 580, y: 335 }
    const r = sameSideRoute(s, t, 'right', adapter, game)
    expect(r.points[0]).toEqual(s)
    expect(r.points.at(-1)).toEqual(t)
    expect(crossesAny(r.points, [adapter, game])).toBe(false)
    // 相手の端子には、右から入る
    expect(r.points.at(-2)!.x).toBeGreaterThan(t.x)
    expect(r.labelX).toBeGreaterThan(580)
    expect(r.labelSide).toBe('right')
    expect(r.path.startsWith('M 100 330')).toBe(true)
  })

  test('右と右：向きを逆にしても（右の箱から左の箱へ）くぐらない', () => {
    const r = sameSideRoute({ x: 580, y: 335 }, { x: 100, y: 330 }, 'right', game, adapter)
    expect(crossesAny(r.points, [adapter, game])).toBe(false)
    expect(r.points.at(-2)!.x).toBeGreaterThan(100)
  })

  test('左と左：箱の外側（左）を回る。ラベルは、両方の箱より左', () => {
    const s = { x: 480, y: 330 }
    const t = { x: 0, y: 320 }
    const r = sameSideRoute(s, t, 'left', game, adapter)
    expect(crossesAny(r.points, [adapter, game])).toBe(false)
    expect(r.points.at(-2)!.x).toBeLessThan(0)
    expect(r.labelX).toBeLessThan(0)
    expect(r.labelSide).toBe('left')
  })

  test('縦に並んだ箱（右と右）は、そのまま右の通り道でつなぐ', () => {
    const top: Rect = { x: 0, y: 0, width: 100, height: 60 }
    const bottom: Rect = { x: 0, y: 200, width: 120, height: 60 }
    const r = sameSideRoute({ x: 100, y: 30 }, { x: 120, y: 230 }, 'right', top, bottom)
    expect(r.points).toHaveLength(4)
    expect(crossesAny(r.points, [top, bottom])).toBe(false)
    expect(r.labelY).toBe(130)
  })
})

// 横の線分だけを取り出す（縦の短い線分が別の箱に重なるのは、端子につながって見えないので許す）
function horizontalCrossesAny(points: Point[], rects: Rect[]): boolean {
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1], points[i]]
    if (p.y !== q.y) continue
    for (const r of rects) if (crosses(p, q, shrink(r))) return true
  }
  return false
}

describe('sameSideRoute：両端以外の箱（obstacles）', () => {
  // 左の列に 2 台（上が「居間の PC」、下が「予備の PC」）、右に「モニター」。どれも同じ定義の大きさで、端子の行の高さがそろう
  const livingPc: Rect = { x: 0, y: 0, width: 200, height: 140 }
  const sparePc: Rect = { x: 0, y: 300, width: 200, height: 140 }
  const monitor: Rect = { x: 440, y: 0, width: 200, height: 140 }

  test('左と左：下の箱からモニターへの線の横の線分が、間の箱（居間の PC）の内側の高さを通らない', () => {
    // 予備の PC の LAN（左）→ モニターの USB-C（左）。居間の PC の LAN も y 120 の行にある
    const s = { x: 0, y: 120 + 300 }
    const t = { x: 440, y: 120 }
    const r = sameSideRoute(s, t, 'left', sparePc, monitor, [livingPc])
    expect(r.points[0]).toEqual(s)
    expect(r.points.at(-1)).toEqual(t)
    expect(horizontalCrossesAny(r.points, [livingPc])).toBe(false)
    expect(crossesAny(r.points, [sparePc, monitor])).toBe(false)
    // 相手の端子には、左（外側）から入る
    expect(r.points.at(-2)!.x).toBeLessThan(t.x)
    // ラベルは、どの箱より左
    expect(r.labelX).toBeLessThan(0)
  })

  test('右と右：横に並んだ 3 台の真ん中の箱を、頭の横の線分がくぐらない', () => {
    const left: Rect = { x: 0, y: 0, width: 100, height: 80 }
    const middle: Rect = { x: 240, y: 0, width: 100, height: 80 }
    const far: Rect = { x: 480, y: 200, width: 100, height: 80 }
    const s = { x: 100, y: 50 }
    const t = { x: 580, y: 250 }
    const r = sameSideRoute(s, t, 'right', left, far, [middle])
    expect(horizontalCrossesAny(r.points, [middle])).toBe(false)
    expect(crossesAny(r.points, [left, far])).toBe(false)
    expect(r.points.at(-2)!.x).toBeGreaterThan(t.x)
  })

  test('回った先の高さに別の箱があれば、それも含めて回る', () => {
    const a: Rect = { x: 0, y: 0, width: 100, height: 80 }
    const b: Rect = { x: 480, y: 400, width: 100, height: 80 }
    // s の行をふさぐ箱と、その下を回った高さをふさぐ箱
    const first: Rect = { x: 200, y: 0, width: 100, height: 80 }
    const second: Rect = { x: 200, y: 90, width: 100, height: 80 }
    const r = sameSideRoute({ x: 100, y: 40 }, { x: 580, y: 440 }, 'right', a, b, [first, second])
    expect(horizontalCrossesAny(r.points, [first, second])).toBe(false)
    expect(crossesAny(r.points, [a, b])).toBe(false)
  })

  test('通り道から離れた箱は、通り道を変えない', () => {
    const away: Rect = { x: 0, y: 1000, width: 100, height: 80 }
    const s = { x: 100, y: 330 }
    const t = { x: 580, y: 335 }
    expect(sameSideRoute(s, t, 'right', adapter, game, [away])).toEqual(sameSideRoute(s, t, 'right', adapter, game))
  })
})

describe('corridor', () => {
  test('横の線分が通りうる x の範囲（右なら、近いほうの右の縁から通り道まで。左はその裏返し）', () => {
    expect(corridor('right', adapter, game)).toEqual({ x0: 100, x1: 604 })
    expect(corridor('left', adapter, game)).toEqual({ x0: -24, x1: 480 })
  })
})

// ---- 両端が反対側の線（出力 → 入力、入力 → 出力）

// 箱を 12 px 広げる（線は、箱からこれだけ離れて通る）
const MARGIN = 12
const grow = (r: Rect, m = MARGIN): Rect => ({ x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m })
const overlap = (p: Rect, q: Rect) => p.x < q.x + q.width && p.x + p.width > q.x && p.y < q.y + q.height && p.y + p.height > q.y
// 道の線分のどれかが、箱（広げたもの）の内側を通るか。最初と最後の線分（端子から出る短い線）は、両端の箱の縁に触れるので、
// ends に入れた箱については、最初と最後の線分を除いて調べる
function hitsAny(points: Point[], rects: Rect[], ends: Rect[] = []): boolean {
  for (let i = 1; i < points.length; i++) {
    const stub = i === 1 || i === points.length - 1
    for (const r of rects) if (crosses(points[i - 1], points[i], grow(r))) return true
    if (!stub) for (const r of ends) if (crosses(points[i - 1], points[i], grow(r))) return true
  }
  return false
}
// 端子から出る短い線も含めて、両端の箱そのもの（縁を除く内側）を通らない
const throughEnds = (points: Point[], ends: Rect[]) => crossesAny(points, ends)

describe('oppositeSideRoute', () => {
  // 同じ定義の機器を、横に 3 台（端子の行の高さがそろう）
  const left: Rect = { x: 0, y: 0, width: 200, height: 140 }
  const middle: Rect = { x: 440, y: 0, width: 200, height: 140 }
  const right: Rect = { x: 880, y: 0, width: 200, height: 140 }

  test('間に箱が無ければ null（ふつうの通り道 stepRoute を使う）', () => {
    expect(oppositeSideRoute({ x: 200, y: 100 }, { x: 440, y: 100 }, left, middle, [right])).toBeNull()
  })

  describe('null を返す条件（stepRoute が箱を通るか）', () => {
    // 右下の箱（高さが違うので、stepRoute は両端の中ほど x = 540 で 1 度だけ縦に折れる）
    const lower: Rect = { x: 880, y: 300, width: 200, height: 140 }
    const s = { x: 200, y: 100 }
    const t = { x: 880, y: 350 }

    test('途中に箱が無い（高さが違っても）→ null', () => {
      expect(stepRoute(s, t).points).toHaveLength(4)
      expect(oppositeSideRoute(s, t, left, lower, [])).toBeNull()
    })

    test('間の箱が、縦の線分にだけ当たる（横の線分には当たらない）→ 折れ線を返す', () => {
      // x = 540 の縦の線分（y 100〜350）に当たる。y = 100 と y = 350 の横の線分には当たらない
      const pillar: Rect = { x: 500, y: 180, width: 80, height: 80 }
      const r = oppositeSideRoute(s, t, left, lower, [pillar])
      expect(r).not.toBeNull()
      expect(r!.points.length).toBeGreaterThan(2)
      expect(hitsAny(r!.points, [pillar], [left, lower])).toBe(false)
    })

    test('戻る向き（右の端子が、相手の左の端子より右）→ 間に箱が無くても null にならない', () => {
      // 右の縁の端子（x 640）が、相手の左の縁の端子（x 600）より右。stepRoute の縦の線分（x 620）が、両端の箱を通る
      const a: Rect = { x: 440, y: 0, width: 200, height: 140 }
      const b: Rect = { x: 600, y: 300, width: 200, height: 140 }
      const r = oppositeSideRoute({ x: 640, y: 100 }, { x: 600, y: 350 }, a, b, [])
      expect(r).not.toBeNull()
      expect(throughEnds(r!.points, [a, b])).toBe(false)
    })
  })

  test('横に 3 台：左の出力と右の入力。真ん中の箱を通らず、ラベルはどの箱とも重ならない', () => {
    const s = { x: 200, y: 100 }
    const t = { x: 880, y: 100 }
    const r = oppositeSideRoute(s, t, left, right, [middle])
    expect(r).not.toBeNull()
    expect(r!.points[0]).toEqual(s)
    expect(r!.points.at(-1)).toEqual(t)
    expect(hitsAny(r!.points, [middle], [left, right])).toBe(false)
    expect(throughEnds(r!.points, [left, right])).toBe(false)
    // 出力からは右へ出て、入力には左から入る
    expect(r!.points[1].x).toBeGreaterThan(s.x)
    expect(r!.points.at(-2)!.x).toBeLessThan(t.x)
    // 真ん中の箱の上か下を回る
    const ys = r!.points.map((p) => p.y)
    expect(Math.min(...ys) < middle.y || Math.max(...ys) > middle.y + middle.height).toBe(true)
    // ラベル（見込みの大きさ）が、どの箱とも重ならない
    for (const box of [left, middle, right]) expect(overlap(labelRect(r!), box)).toBe(false)
    expect(r!.path.startsWith('M 200 100 L ')).toBe(true)
    // 真ん中の箱の端子のすぐ横（左右 48 px）と、縁のすぐ近く（上下 24 px）を、線が通らない（その箱の端子につながって見えないように）
    const near = { x: middle.x - 48, y: middle.y - 24, width: middle.width + 96, height: middle.height + 48 }
    expect(r!.points.slice(1).some((p, i) => crosses(r!.points[i], p, near))).toBe(false)
  })

  test('間の箱が 2 つ', () => {
    const second: Rect = { x: 1320, y: 20, width: 200, height: 140 }
    const far: Rect = { x: 1760, y: 0, width: 200, height: 140 }
    const r = oppositeSideRoute({ x: 200, y: 100 }, { x: 1760, y: 100 }, left, far, [middle, second, right])
    expect(r).not.toBeNull()
    expect(hitsAny(r!.points, [middle, second, right], [left, far])).toBe(false)
    expect(throughEnds(r!.points, [left, far])).toBe(false)
    for (const box of [left, middle, second, right, far]) expect(overlap(labelRect(r!), box)).toBe(false)
  })

  test('間の箱が上下にずれていて、線に触れない → null', () => {
    const below: Rect = { x: 440, y: 300, width: 200, height: 140 }
    const above: Rect = { x: 440, y: -400, width: 200, height: 140 }
    expect(oppositeSideRoute({ x: 200, y: 100 }, { x: 880, y: 100 }, left, right, [below, above])).toBeNull()
  })

  test('右から左へ戻る向き（左の箱の入力と、右の箱の出力）：両端の箱も、間の箱も通らない', () => {
    // 左の箱の入力（左の縁）から、右の箱の出力（右の縁）へ
    const s = { x: 0, y: 100 }
    const t = { x: 1080, y: 100 }
    const r = oppositeSideRoute(s, t, left, right, [middle])
    expect(r).not.toBeNull()
    expect(hitsAny(r!.points, [middle], [left, right])).toBe(false)
    expect(throughEnds(r!.points, [left, right])).toBe(false)
    // 入力からは左へ出て、出力には右から入る
    expect(r!.points[1].x).toBeLessThan(s.x)
    expect(r!.points.at(-2)!.x).toBeGreaterThan(t.x)
    for (const box of [left, middle, right]) expect(overlap(labelRect(r!), box)).toBe(false)
  })

  test('右から左へ戻る向きは、間に箱が無くても、両端の箱を通らない', () => {
    // 右の箱の出力（右の縁）から、左の箱の入力（左の縁）へ。ベジェ曲線だと、両方の箱をくぐる
    const r = oppositeSideRoute({ x: 640, y: 100 }, { x: 0, y: 90 }, middle, left, [])
    expect(r).not.toBeNull()
    expect(hitsAny(r!.points, [], [middle, left])).toBe(false)
    expect(throughEnds(r!.points, [middle, left])).toBe(false)
  })

  test('同じ箱の出力から入力へ（ケーブルをはさむ前の、同じ実物の 2 つのポート）：箱を通らない', () => {
    const r = oppositeSideRoute({ x: 200, y: 80 }, { x: 0, y: 120 }, left, left, [])
    expect(r).not.toBeNull()
    expect(throughEnds(r!.points, [left])).toBe(false)
  })

  test('乱数で 2000 通りの配置：返った道は、両端以外の箱（余白つき）と、両端の箱を通らない。ラベルの点は箱の外', () => {
    const rand = mulberry32(20261224)
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
    let routed = 0
    for (let n = 0; n < 2000; n++) {
      // 箱を 3〜8 個。箱どうしのすき間は 40 以上（placement.ts と同じ）
      const boxes: Rect[] = []
      const count = int(3, 8)
      for (let tries = 0; boxes.length < count && tries < 200; tries++) {
        const r = { x: int(0, 1200), y: int(0, 800), width: int(120, 240), height: int(60, 180) }
        if (!boxes.some((q) => overlap(grow(r, 20), grow(q, 20)))) boxes.push(r)
      }
      const [a, b, ...others] = boxes
      // 反対側：右（出力）→ 左（入力）か、左（入力）→ 右（出力）
      const fromRight = rand() < 0.5
      const s = { x: fromRight ? a.x + a.width : a.x, y: int(a.y + 40, a.y + a.height - 10) }
      const t = { x: fromRight ? b.x : b.x + b.width, y: int(b.y + 40, b.y + b.height - 10) }
      const r = oppositeSideRoute(s, t, a, b, others)
      if (r === null) continue
      routed++
      const where = JSON.stringify({ n, s, t, a, b, others, points: r.points })
      expect(r.points[0], where).toEqual(s)
      expect(r.points.at(-1), where).toEqual(t)
      expect(hitsAny(r.points, others, [a, b]), where).toBe(false)
      expect(throughEnds(r.points, [a, b]), where).toBe(false)
      const inside = (p: Point, q: Rect) => p.x > q.x && p.x < q.x + q.width && p.y > q.y && p.y < q.y + q.height
      expect(boxes.some((q) => inside({ x: r.labelX, y: r.labelY }, q)), where).toBe(false)
    }
    // 道を作った配置が、十分にある（null ばかりで通っていないのではない）
    expect(routed).toBeGreaterThan(500)
  })
})

// ---- 回り道の重さ。箱を 1 つ動かすたびに、反対側の線は回り道を計算し直すので、両端の近くの箱だけを見る。
// 時間（ms）は機械によって揺れるので、機械に左右されない量（見た箱の数と、格子の点の数）で確かめる

// 列ごとに箱を縦に並べる（列の間 420 px、箱 220 × 116〜200、縦の間 40）。結線図の、ふつうの並びに近い形
function columns(cols: number, perCol: number): Rect[][] {
  const out: Rect[][] = []
  for (let c = 0; c < cols; c++) {
    const col: Rect[] = []
    let y = 0
    for (let r = 0; r < perCol; r++) {
      const height = 116 + 28 * ((c + r) % 4)
      col.push({ x: c * 420, y, width: 220, height })
      y += height + 40
    }
    out.push(col)
  }
  return out
}

describe('oppositeSideRoute の重さ（近くの箱だけを見る）', () => {
  // 40 箱（5 列 × 8）。2 列目の上から 3 つ目の出力から、4 列目の上から 3 つ目の入力へ（3 列目をまたぐ）
  const grid = columns(5, 8)
  const all = grid.flat()
  const a = grid[1][2]
  const b = grid[3][2]
  const s = { x: a.x + a.width, y: a.y + 60 }
  const t = { x: b.x, y: b.y + 60 }
  const others = all.filter((r) => r !== a && r !== b)

  test('40 箱の並びで、1 本の線が道に使う箱は 16 個以下、格子の点は 1000 個以下（絞る前は 38 個と 2910 個）。道は、どの箱も通らない', () => {
    const stats: RouteStats = { obstacles: -1, points: -1 }
    const r = oppositeSideRoute(s, t, a, b, others, stats)
    expect(r).not.toBeNull()
    expect(hitsAny(r!.points, others, [a, b])).toBe(false)
    expect(throughEnds(r!.points, [a, b])).toBe(false)
    expect(stats.obstacles).toBeGreaterThan(0)
    expect(stats.obstacles).toBeLessThanOrEqual(16)
    expect(stats.points).toBeGreaterThan(0)
    expect(stats.points).toBeLessThanOrEqual(1000)
  })

  test('遠く離れた箱を足しても、道も、見る箱の数も、格子の点の数も変わらない', () => {
    const near: RouteStats = { obstacles: -1, points: -1 }
    const far: RouteStats = { obstacles: -1, points: -1 }
    const away = columns(4, 6).flat().map((r) => ({ ...r, x: r.x + 4000, y: r.y + 3000 }))
    const r1 = oppositeSideRoute(s, t, a, b, others, near)
    const r2 = oppositeSideRoute(s, t, a, b, [...others, ...away], far)
    expect(r2).toEqual(r1)
    expect(far).toEqual(near)
  })

  test('見る範囲（routeArea）は、両端の箱を含み、遠くの箱とは重ならない', () => {
    const area = routeArea(s, t, a, b)
    for (const box of [a, b]) {
      expect(area.x).toBeLessThanOrEqual(box.x)
      expect(area.y).toBeLessThanOrEqual(box.y)
      expect(area.x + area.width).toBeGreaterThanOrEqual(box.x + box.width)
      expect(area.y + area.height).toBeGreaterThanOrEqual(box.y + box.height)
    }
    expect(overlap(area, grid[1][7])).toBe(false)
    expect(overlap(area, grid[3][7])).toBe(false)
  })

  test('範囲の縁にかかる、縦に長い箱があっても、道はその箱を通らない（範囲の外へ回らない）', () => {
    const left: Rect = { x: 0, y: 0, width: 200, height: 140 }
    const right: Rect = { x: 880, y: 0, width: 200, height: 140 }
    // 間の箱が、上下に範囲の外まで伸びている
    const tall: Rect = { x: 440, y: -3000, width: 200, height: 6000 }
    const r = oppositeSideRoute({ x: 200, y: 100 }, { x: 880, y: 100 }, left, right, [tall])
    if (r !== null) expect(hitsAny(r.points, [tall], [left, right])).toBe(false)
  })

  test('乱数で 300 通りの、箱の多い配置（20〜60 個）：返った道は、範囲の外の箱も含めて、両端以外のどの箱も通らない', () => {
    const rand = mulberry32(20261225)
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
    let routed = 0
    for (let n = 0; n < 300; n++) {
      const boxes: Rect[] = []
      const count = int(20, 60)
      for (let tries = 0; boxes.length < count && tries < 2000; tries++) {
        const r = { x: int(0, 3000), y: int(0, 2400), width: int(120, 240), height: int(60, 400) }
        if (!boxes.some((q) => overlap(grow(r, 20), grow(q, 20)))) boxes.push(r)
      }
      const [a, b, ...rest] = boxes
      const fromRight = rand() < 0.5
      const s = { x: fromRight ? a.x + a.width : a.x, y: int(a.y + 40, a.y + a.height - 10) }
      const t = { x: fromRight ? b.x : b.x + b.width, y: int(b.y + 40, b.y + b.height - 10) }
      const r = oppositeSideRoute(s, t, a, b, rest)
      if (r === null) continue
      routed++
      const where = JSON.stringify({ n, s, t, a, b, points: r.points })
      expect(hitsAny(r.points, rest, [a, b]), where).toBe(false)
      expect(throughEnds(r.points, [a, b]), where).toBe(false)
      // ラベル（見込みの大きさ）は、道を作れた場所に置けたなら、範囲の外の箱とも重ならない
      const label = labelRect(r)
      const area = routeArea(s, t, a, b)
      const hidden = rest.filter((q) => overlap(label, q))
      expect(hidden.every((q) => overlap(q, area)), where).toBe(true)
    }
    expect(routed).toBeGreaterThan(100)
  })
})

// 種を決めた乱数（毎回同じ並び）
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('roundedPath', () => {
  test('直角 1 つ：M、L、Q、L の順。弧の両端は、角から 8 px', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }])).toBe('M 0 0 L 92 0 Q 100 0 100 8 L 100 50')
  })

  test('線分が 10 px のとき、半径は 5 px（短いほうの半分）', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 100 }])).toBe('M 0 0 L 5 0 Q 10 0 10 5 L 10 100')
  })

  test('半径を指定できる', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }], 20)).toBe('M 0 0 L 80 0 Q 100 0 100 20 L 100 50')
  })

  test('同じ点が続く・一直線の 3 点では、弧を入れない', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }])).toBe('M 0 0 L 50 0 L 100 0')
  })

  test('点が 2 つなら、まっすぐ', () => {
    expect(roundedPath([{ x: 0, y: 5 }, { x: 40, y: 5 }])).toBe('M 0 5 L 40 5')
  })

  test('数は、小数 2 桁までに丸める', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100.123, y: 0 }, { x: 100.123, y: 50 }])).toBe('M 0 0 L 92.12 0 Q 100.12 0 100.12 8 L 100.12 50')
  })

  test('上へ曲がる・左へ曲がる向きでも、弧は角のそば', () => {
    expect(roundedPath([{ x: 100, y: 50 }, { x: 0, y: 50 }, { x: 0, y: 0 }])).toBe('M 100 50 L 8 50 Q 0 50 0 42 L 0 0')
  })
})

describe('stepRoute', () => {
  test('左から右：s、中ほど上、中ほど下、t の 4 点。ラベルは、縦の線分の中ほどの右（余地があるとき）', () => {
    const s = { x: 200, y: 100 }
    const t = { x: 800, y: 180 }
    const r = stepRoute(s, t)
    expect(r.points).toEqual([s, { x: 500, y: 100 }, { x: 500, y: 180 }, t])
    expect(r.labelY).toBe(140)
    expect(r.labelX).toBeGreaterThan(500)
    expect(r.labelSide).toBe('right')
    expect(r.path).toContain('Q')
    expect(r.path.startsWith('M 200 100 L ')).toBe(true)
  })

  test('相手の箱までの余地が、ラベルの幅より狭いなら、ラベルは縦の線分の中ほどに重ねる（相手の箱に隠れない）', () => {
    const r = stepRoute({ x: 200, y: 100 }, { x: 440, y: 180 })
    expect(r.labelX).toBe(320)
    expect(r.labelY).toBe(140)
    expect(r.labelSide).toBe('center')
    expect(labelRect(r).x + labelRect(r).width).toBeLessThanOrEqual(440)
  })

  test('高さが同じなら、点は 2 つで、まっすぐ（弧なし）', () => {
    const r = stepRoute({ x: 200, y: 100 }, { x: 440, y: 100 })
    expect(r.points).toHaveLength(2)
    expect(r.path).toBe('M 200 100 L 440 100')
  })
})

describe('3 つの通り道の path', () => {
  test('どれも、M、L、Q だけ（曲線の C を含まない）で、折れる所に弧がある', () => {
    const box: Rect = { x: 440, y: 0, width: 200, height: 140 }
    const left: Rect = { x: 0, y: 0, width: 200, height: 140 }
    const far: Rect = { x: 880, y: 0, width: 200, height: 140 }
    const paths = [
      sameSideRoute({ x: 100, y: 330 }, { x: 580, y: 335 }, 'right', adapter, game).path,
      oppositeSideRoute({ x: 200, y: 100 }, { x: 880, y: 100 }, left, far, [box])!.path,
      stepRoute({ x: 0, y: 0 }, { x: 100, y: 60 }).path,
    ]
    for (const path of paths) {
      expect(path).toMatch(/^[MLQ0-9. -]+$/)
      expect(path).toContain('Q')
    }
  })
})

describe('mainVertical', () => {
  const s = { x: 0, y: 0 }
  const t = { x: 200, y: 80 }

  test('1 度折れる線：真ん中の縦の線分', () => {
    expect(mainVertical([s, { x: 100, y: 0 }, { x: 100, y: 80 }, t])).toEqual({ index: 1, x: 100, y0: 0, y1: 80, top: -1 })
  })

  test('下から上へ折れても、y0 <= y1', () => {
    expect(mainVertical([t, { x: 100, y: 80 }, { x: 100, y: 0 }, s])).toEqual({ index: 1, x: 100, y0: 0, y1: 80, top: -1 })
  })

  test('まっすぐ（縦の線分が無い）なら null', () => {
    expect(mainVertical([s, { x: 200, y: 0 }])).toBeNull()
    expect(mainVertical([])).toBeNull()
    expect(mainVertical([s])).toBeNull()
  })

  test('縦の線分が 2 つなら、長いほう', () => {
    const points = [s, { x: 20, y: 0 }, { x: 20, y: 30 }, { x: 100, y: 30 }, { x: 100, y: 200 }, { x: 180, y: 200 }, { x: 200, y: 200 }]
    expect(mainVertical(points)).toEqual({ index: 3, x: 100, y0: 30, y1: 200, top: -1 })
  })

  test('同じ長さなら、先のもの', () => {
    const points = [s, { x: 20, y: 0 }, { x: 20, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 100 }, { x: 200, y: 100 }]
    expect(mainVertical(points)?.index).toBe(1)
  })

  test('top：縦の線分の上の端から、横の線分が左へ出るなら −1、右へ出るなら 1', () => {
    expect(mainVertical([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 200, y: 80 }])?.top).toBe(-1)
    expect(mainVertical([{ x: 200, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }])?.top).toBe(1)
    // 隣が同じ x（縦に続く）なら 1
    expect(mainVertical([{ x: 100, y: -50 }, { x: 100, y: -20 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 200, y: 80 }])?.top).toBe(1)
  })

  test('両端の点に触れる線分（端子から直に縦へ出るもの）と、長さ 0 のものは数えない', () => {
    // 先頭と最後の線分が縦。真ん中は横だけ
    expect(mainVertical([s, { x: 0, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 300 }])).toBeNull()
    // 同じ点の続き（長さ 0）
    expect(mainVertical([s, { x: 100, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }])).toBeNull()
  })
})

describe('shiftRoute', () => {
  const route = stepRoute({ x: 0, y: 0 }, { x: 200, y: 80 })

  test('縦の線分の x を dx だけ動かす（前後の横の線分が伸び縮み）。ラベルも動き、path を作り直す', () => {
    const r = shiftRoute(route, 16)
    expect(r.points).toEqual([{ x: 0, y: 0 }, { x: 116, y: 0 }, { x: 116, y: 80 }, { x: 200, y: 80 }])
    expect(r.labelX).toBe(route.labelX + 16)
    expect(r.labelY).toBe(route.labelY)
    expect(r.path).not.toBe(route.path)
    expect(r.path).toBe(roundedPath(r.points))
    // 元の通り道は変えない
    expect(route.points[1]).toEqual({ x: 100, y: 0 })
  })

  test('dx が 0、または縦の線分が無ければ、同じ route を返す', () => {
    expect(shiftRoute(route, 0)).toBe(route)
    const straight = stepRoute({ x: 0, y: 0 }, { x: 200, y: 0 })
    expect(shiftRoute(straight, 16)).toBe(straight)
  })
})

describe('lanes', () => {
  test('LANE_STEP は 8', () => {
    expect(LANE_STEP).toBe(8)
  })

  test('同じ x・y0・top の 3 本：key の順に −8、0、8', () => {
    const m = lanes([
      { key: 'c3', x: 100, y0: 0, y1: 80, top: 1 },
      { key: 'c1', x: 100, y0: 0, y1: 120, top: 1 },
      { key: 'c2', x: 100, y0: 0, y1: 60, top: 1 },
    ])
    expect(m.get('c1')).toBe(-8)
    expect(m.get('c2')).toBe(0)
    expect(m.get('c3')).toBe(8)
  })

  test('y が離れた 2 本は、どちらも 0', () => {
    const m = lanes([
      { key: 'a', x: 100, y0: 0, y1: 80, top: 1 },
      { key: 'b', x: 100, y0: 100, y1: 180, top: 1 },
    ])
    expect([m.get('a'), m.get('b')]).toEqual([0, 0])
  })

  test('x が 8 離れた 2 本は、どちらも 0', () => {
    const m = lanes([
      { key: 'a', x: 100, y0: 0, y1: 80, top: 1 },
      { key: 'b', x: 108, y0: 0, y1: 80, top: 1 },
    ])
    expect([m.get('a'), m.get('b')]).toEqual([0, 0])
  })

  test('つながりは、たどって広げる（a と c は離れていても、b を通して同じ組）', () => {
    const m = lanes([
      { key: 'a', x: 100, y0: 0, y1: 80, top: 1 },
      { key: 'b', x: 106, y0: 0, y1: 80, top: 1 },
      { key: 'c', x: 112, y0: 0, y1: 80, top: 1 },
    ])
    expect([m.get('a'), m.get('b'), m.get('c')]).toEqual([-8, 0, 8])
  })

  test('入れる順を変えても、同じ結果', () => {
    const entries: Parameters<typeof lanes>[0] = [
      { key: 'a', x: 100, y0: 0, y1: 80, top: 1 },
      { key: 'b', x: 103, y0: 50, y1: 90, top: 1 },
      { key: 'c', x: 300, y0: 0, y1: 80, top: 1 },
      { key: 'd', x: 100, y0: 70, y1: 200, top: 1 },
    ]
    const forward = lanes(entries)
    const backward = lanes([...entries].reverse())
    expect([...backward.entries()].sort()).toEqual([...forward.entries()].sort())
    expect(forward.get('c')).toBe(0)
  })

  test('上の端で左から来る線（top −1）は、上にあるほど右の車線', () => {
    const m = lanes([
      { key: 'a', x: 100, y0: 0, y1: 200, top: -1 },
      { key: 'b', x: 100, y0: 23, y1: 223, top: -1 },
      { key: 'c', x: 100, y0: 46, y1: 246, top: -1 },
    ])
    expect([m.get('a'), m.get('b'), m.get('c')]).toEqual([8, 0, -8])
  })

  test('上の端で右へ出る線（top 1）は、上にあるほど左の車線', () => {
    const m = lanes([
      { key: 'c', x: 100, y0: 0, y1: 200, top: 1 },
      { key: 'b', x: 100, y0: 23, y1: 223, top: 1 },
      { key: 'a', x: 100, y0: 46, y1: 246, top: 1 },
    ])
    expect([m.get('c'), m.get('b'), m.get('a')]).toEqual([-8, 0, 8])
  })

  // 縦と横の線分が、端以外で交わる所の数
  function crossings(routes: Point[][]): number {
    const segs = (pts: Point[]) => pts.slice(1).map((q, i) => [pts[i], q] as const)
    let n = 0
    for (let i = 0; i < routes.length; i++) {
      for (let j = 0; j < routes.length; j++) {
        if (i === j) continue
        for (const [p, q] of segs(routes[i])) {
          if (p.x !== q.x) continue
          for (const [r, u] of segs(routes[j])) {
            if (r.y !== u.y) continue
            const inX = p.x > Math.min(r.x, u.x) && p.x < Math.max(r.x, u.x)
            const inY = r.y > Math.min(p.y, q.y) && r.y < Math.max(p.y, q.y)
            if (inX && inY) n++
          }
        }
      }
    }
    return n
  }
  function laid(routes: { key: string; route: ReturnType<typeof stepRoute> }[]) {
    const entries = routes.map(({ key, route }) => ({ key, ...mainVertical(route.points)! }))
    const m = lanes(entries)
    return routes.map(({ key, route }) => shiftRoute(route, m.get(key)!).points)
  }

  test('同じ 2 つの箱の間の平行な 3 本（左上の箱から右下の箱へ）は、ずらした後に交わらない', () => {
    const routes = [0, 1, 2].map((i) => ({ key: `c${i + 1}`, route: stepRoute({ x: 150, y: 65 + 23 * i }, { x: 415, y: 325 + 23 * i }) }))
    const points = laid(routes)
    expect(crossings(points)).toBe(0)
    // 上の端子から出る線の縦の線分が、いちばん右
    expect(points[0][1].x).toBeGreaterThan(points[2][1].x)
  })

  test('右上の箱から左下の箱への平行な 3 本も、交わらない', () => {
    const routes = [0, 1, 2].map((i) => ({ key: `c${i + 1}`, route: stepRoute({ x: 415, y: 65 + 23 * i }, { x: 150, y: 325 + 23 * i }) }))
    expect(crossings(laid(routes))).toBe(0)
  })

  test('同じ側を回り込む入れ子の 2 本（上下に並んだ箱の、右の端子どうし）も、ずらした後に交わらない', () => {
    const a: Rect = { x: 0, y: 0, width: 100, height: 70 }
    const b: Rect = { x: 0, y: 200, width: 100, height: 70 }
    // 外側：a の上の端子 → b の下の端子。内側：a の下の端子 → b の上の端子
    const outer = sameSideRoute({ x: 100, y: 10 }, { x: 100, y: 260 }, 'right', a, b)
    const inner = sameSideRoute({ x: 100, y: 40 }, { x: 100, y: 220 }, 'right', a, b)
    // ずらす前は、同じ x の縦の線分（同じ組になる）
    expect(mainVertical(outer.points)!.x).toBe(mainVertical(inner.points)!.x)
    const routes = [
      { key: 'c1', route: outer },
      { key: 'c2', route: inner },
    ]
    const entries = routes.map(({ key, route }) => ({ key, ...mainVertical(route.points)! }))
    const m = lanes(entries)
    const points = routes.map(({ key, route }) => shiftRoute(route, clampLane(route.points, m.get(key)!)).points)
    expect(crossings(points)).toBe(0)
    // 外側の線が、外（右）の車線
    expect(points[0][1].x).toBeGreaterThan(points[1][1].x)
  })
})

describe('clampLane（自動の車線で、横の線分が逆を向かないようにする）', () => {
  test('縮む側の横の線分の長さから、角の半径 8 を引いた分までに抑える', () => {
    // 縦の線分は x 10。前の横の線分は左から 10、後ろは右へ 10
    const points = stepRoute({ x: 0, y: 0 }, { x: 20, y: 80 }).points
    expect(clampLane(points, 8)).toBe(2)
    expect(clampLane(points, -8)).toBe(-2)
    expect(clampLane(points, 1)).toBe(1)
  })

  test('伸びる側には抑えない（同じ側を回る線の、外へ向かうずれ）', () => {
    const a: Rect = { x: 0, y: 0, width: 100, height: 70 }
    const b: Rect = { x: 0, y: 200, width: 100, height: 70 }
    const points = sameSideRoute({ x: 100, y: 10 }, { x: 100, y: 260 }, 'right', a, b).points
    // 前後の横の線分は、どちらも左から来る（長さ 24）
    expect(clampLane(points, 40)).toBe(40)
    expect(clampLane(points, -40)).toBe(-16)
  })

  test('短すぎる横の線分では 0。縦の線分が無ければ、そのまま', () => {
    const points = stepRoute({ x: 0, y: 0 }, { x: 10, y: 80 }).points
    expect(clampLane(points, 8)).toBe(0)
    expect(clampLane(points, -8)).toBe(0)
    const straight = stepRoute({ x: 0, y: 0 }, { x: 200, y: 0 }).points
    expect(clampLane(straight, 8)).toBe(8)
  })
})

describe('handleSpot（線のハンドルを置く所）', () => {
  test('HANDLE_SIZE は 44', () => {
    expect(HANDLE_SIZE).toBe(44)
  })

  test('避ける所が無ければ、縦の線分の中ほど', () => {
    expect(handleSpot({ x: 100, y0: 0, y1: 200 }, [])).toEqual({ x: 100, y: 100 })
  })

  // 点を中心にした、当たりの大きさの四角（掴む所の当たり）
  const around = (x: number, y: number): Rect => ({ x: x - 22, y: y - 22, width: 44, height: 44 })

  test('中ほどが、掴む所の当たりやラベルと重なるなら、縦の線分の上で、重ならない所へずらす', () => {
    const spot = handleSpot({ x: 100, y0: 0, y1: 200 }, [around(110, 90)])!
    expect(spot.x).toBe(100)
    expect(spot.y).toBeGreaterThanOrEqual(0)
    expect(spot.y).toBeLessThanOrEqual(200)
    expect(Math.abs(spot.y - 90)).toBeGreaterThanOrEqual(HANDLE_SIZE)
    // ラベル（縦の線分の中ほどの右、高さ 48）
    const label: Rect = { x: 100, y: 76, width: 192, height: 48 }
    const beside = handleSpot({ x: 100, y0: 0, y1: 200 }, [label])!
    expect(beside.y <= 76 - 22 || beside.y >= 124 + 22).toBe(true)
  })

  test('当たりの大きさ（size）を渡せる（図を縮小しているとき、画面の 44 px は図の座標で大きい）', () => {
    // 中ほど 100、避ける所 150：44 なら重ならず、88 なら重なる
    expect(handleSpot({ x: 100, y0: 0, y1: 200 }, [around(100, 150)])).toEqual({ x: 100, y: 100 })
    expect(handleSpot({ x: 100, y0: 0, y1: 200 }, [around(100, 150)], 88)!.y).toBeLessThan(100)
  })

  test('どこに置いても重なるなら、null（出さない）', () => {
    expect(handleSpot({ x: 100, y0: 0, y1: 40 }, [around(100, 0), around(100, 40)])).toBeNull()
  })
})
