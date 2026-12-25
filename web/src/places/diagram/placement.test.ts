import { describe, expect, test } from 'vitest'
import { cableMidpoint, insideRect, placeMany, placeNear, visibleRect } from './placement'

const size = { width: 200, height: 100 }

describe('placeNear', () => {
  test('空いていれば、中央に箱の中心が来る位置（整数）', () => {
    expect(placeNear({ x: 100.4, y: 50.6 }, [], size)).toEqual({ x: 0, y: 1 })
  })

  test('ほかの箱と重なるときは、少しずらす。ずらした先も重ならない', () => {
    const taken = [{ x: 0, y: 0, width: 200, height: 100 }]
    const p = placeNear({ x: 100, y: 50 }, taken, size)
    expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true)
    expect(p).not.toEqual({ x: 0, y: 0 })
    const overlaps = p.x < 200 && p.x + 200 > 0 && p.y < 100 && p.y + 100 > 0
    expect(overlaps).toBe(false)
    // 中央の近く
    expect(Math.abs(p.x) + Math.abs(p.y)).toBeLessThan(600)
  })

  test('±100000 に収める', () => {
    expect(placeNear({ x: 500000, y: -500000 }, [], size)).toEqual({ x: 100000, y: -100000 })
  })
})

describe('placeMany', () => {
  test('n 個を、中央のまわりに、互いにもほかの箱とも重ならない整数の位置で', () => {
    const taken = [{ x: -100, y: -50, width: 200, height: 100 }]
    const points = placeMany({ x: 0, y: 0 }, taken, 7, size)
    expect(points).toHaveLength(7)
    const rects = [...taken, ...points.map((p) => ({ ...p, ...size }))]
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const overlaps = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
        expect(overlaps).toBe(false)
      }
    }
    expect(points.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y))).toBe(true)
    // 中央の近く（格子は 3 列 × 3 行の大きさ）
    expect(points.every((p) => Math.abs(p.x) < 1000 && Math.abs(p.y) < 700)).toBe(true)
  })

  test('1 個なら placeNear と同じ', () => {
    expect(placeMany({ x: 100.4, y: 50.6 }, [], 1, size)).toEqual([placeNear({ x: 100.4, y: 50.6 }, [], size)])
  })
})

describe('cableMidpoint', () => {
  test('両端の箱の中ほど（整数）', () => {
    expect(cableMidpoint({ x: 0, y: 0 }, { x: 301, y: -100 })).toEqual({ x: 151, y: -50 })
  })
})

describe('visibleRect', () => {
  test('見えている範囲（図の座標）。図の枠の大きさと、移動・拡大から', () => {
    // 枠 800 × 600、拡大 2、図の原点が画面の (100, -40) に来ている
    expect(visibleRect({ x: 100, y: -40, zoom: 2 }, 800, 600)).toEqual({ x: -50, y: 20, width: 400, height: 300 })
  })
})

describe('insideRect', () => {
  const view = { x: 0, y: 0, width: 400, height: 300 }
  test('箱の全体が収まっていれば true（端に接するのも収まっている）', () => {
    expect(insideRect(view, { x: 10, y: 10, width: 200, height: 100 })).toBe(true)
    expect(insideRect(view, { x: 200, y: 200, width: 200, height: 100 })).toBe(true)
  })
  test('一部でもはみ出せば false', () => {
    expect(insideRect(view, { x: 250, y: 10, width: 200, height: 100 })).toBe(false)
    expect(insideRect(view, { x: 10, y: 250, width: 200, height: 100 })).toBe(false)
    expect(insideRect(view, { x: -1, y: 10, width: 200, height: 100 })).toBe(false)
    expect(insideRect(view, { x: 10, y: -1, width: 200, height: 100 })).toBe(false)
  })
})
