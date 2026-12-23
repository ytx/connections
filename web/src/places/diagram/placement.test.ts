import { describe, expect, test } from 'vitest'
import { cableMidpoint, placeNear } from './placement'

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

describe('cableMidpoint', () => {
  test('両端の箱の中ほど（整数）', () => {
    expect(cableMidpoint({ x: 0, y: 0 }, { x: 301, y: -100 })).toEqual({ x: 151, y: -50 })
  })
})
