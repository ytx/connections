import { describe, expect, test } from 'vitest'
import { sameSideRoute, type Point, type Rect } from './route'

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
