import { describe, expect, test } from 'vitest'
import { itemOf } from '../../test/places'
import type { Item } from '../types'
import { SHORT_TEXT, distanceCm, isShort } from './lengths'

const at = (x: number, y: number, height_cm: number | null = null): Item =>
  itemOf({ room_id: 1, plan_x_cm: x, plan_y_cm: y, height_cm })

describe('distanceCm', () => {
  test('(0,0) と (300,400) は 500', () => {
    expect(distanceCm(at(0, 0), at(300, 400))).toBe(500)
  })

  test('両方の高さがあれば、高さの差を含める（0 と 120 → 514.2）', () => {
    expect(distanceCm(at(0, 0, 0), at(300, 400, 120))).toBe(514.2)
  })

  test('高さが片方だけなら、含めない', () => {
    expect(distanceCm(at(0, 0, 0), at(300, 400))).toBe(500)
    expect(distanceCm(at(0, 0), at(300, 400, 120))).toBe(500)
  })

  test('小数 1 桁に丸める', () => {
    // √(100² + 100²) = 141.421…
    expect(distanceCm(at(0, 0), at(100, 100))).toBe(141.4)
    // 高さの小数も使う。√(3² + 4² + 12.5²) = 13.46…
    expect(distanceCm(at(0, 0, 0.5), at(3, 4, 13))).toBe(13.5)
  })

  test('同じ位置は 0', () => {
    expect(distanceCm(at(7, 7, 10), at(7, 7, 10))).toBe(0)
  })
})

describe('isShort', () => {
  test('長さが距離より短いときだけ true', () => {
    expect(isShort(500, 500)).toBe(false)
    expect(isShort(499.9, 500)).toBe(true)
    expect(isShort(600, 500)).toBe(false)
  })

  test('長さが分からなければ false', () => {
    expect(isShort(null, 500)).toBe(false)
  })

  test('文', () => {
    expect(SHORT_TEXT).toBe('足りないかもしれません')
  })
})
