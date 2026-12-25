import { describe, expect, test } from 'vitest'
import { labelSpot } from './labelSpot'

const size = { width: 100, height: 20 }

describe('labelSpot', () => {
  test('じゃまが無ければ、線の中ほど', () => {
    expect(labelSpot({ x: 0, y: 0 }, { x: 400, y: 0 }, size, [])).toEqual({ x: 200, y: 0 })
  })

  test('中ほどが箱（名前を含む）に重なるなら、重ならない所へずらす', () => {
    const box = { x: 170, y: -15, width: 60, height: 30 }
    const spot = labelSpot({ x: 0, y: 0 }, { x: 400, y: 0 }, size, [box])
    const rect = { x: spot.x - 50, y: spot.y - 10, width: 100, height: 20 }
    const overlaps = rect.x < box.x + box.width && box.x < rect.x + rect.width && rect.y < box.y + box.height && box.y < rect.y + rect.height
    expect(overlaps).toBe(false)
    expect(spot).not.toEqual({ x: 200, y: 0 })
  })

  test('どこへずらしても重なるなら、中ほどのまま', () => {
    const wall = { x: -1000, y: -1000, width: 3000, height: 3000 }
    expect(labelSpot({ x: 0, y: 0 }, { x: 400, y: 0 }, size, [wall])).toEqual({ x: 200, y: 0 })
  })

  test('長さ 0 の線（同じ実物の 2 つのポート）でも、数が壊れない', () => {
    const box = { x: -20, y: -20, width: 40, height: 40 }
    const spot = labelSpot({ x: 0, y: 0 }, { x: 0, y: 0 }, size, [box])
    expect(Number.isFinite(spot.x) && Number.isFinite(spot.y)).toBe(true)
    expect(spot).not.toEqual({ x: 0, y: 0 })
  })
})
