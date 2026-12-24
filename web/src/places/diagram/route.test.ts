import { describe, expect, test } from 'vitest'
import { corridor, sameSideRoute, type Point, type Rect } from './route'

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
