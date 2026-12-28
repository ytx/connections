import { describe, expect, test, vi } from 'vitest'
import { createLaneStore } from './laneStore'
import type { Vertical } from './route'

const v = (x: number, y0 = 0, y1 = 80): Vertical => ({ index: 1, x, y0, y1, top: -1 })

// useLane（描き直しの回数など）は、useLane.test.tsx（jsdom）
describe('createLaneStore', () => {
  test('2 本を届け出ると −4、4。片方を null にすると、残りは 0', () => {
    const store = createLaneStore()
    store.report('a', v(100))
    store.report('b', v(100))
    expect(store.laneOf('a')).toBe(-4)
    expect(store.laneOf('b')).toBe(4)
    store.report('a', null)
    expect(store.laneOf('b')).toBe(0)
    expect(store.laneOf('a')).toBe(0)
  })

  test('届け出ていない key は 0', () => {
    expect(createLaneStore().laneOf('x')).toBe(0)
  })

  test('同じ値をもう一度届け出ても、知らせが飛ばない（別のオブジェクトでも、値が同じなら）', () => {
    const store = createLaneStore()
    const fn = vi.fn()
    store.subscribe(fn)
    store.report('a', v(100))
    expect(fn).toHaveBeenCalledTimes(1)
    store.report('a', v(100))
    expect(fn).toHaveBeenCalledTimes(1)
    // 届け出ていない key の null も、変わらないので知らせない
    store.report('b', null)
    expect(fn).toHaveBeenCalledTimes(1)
    store.report('a', v(101))
    expect(fn).toHaveBeenCalledTimes(2)
    // 上の端の向き（top）だけが変わっても知らせる（並びが変わるため）
    store.report('a', { ...v(101), top: 1 })
    expect(fn).toHaveBeenCalledTimes(3)
  })

  test('subscribe の戻りで、知らせを止める', () => {
    const store = createLaneStore()
    const fn = vi.fn()
    const stop = store.subscribe(fn)
    stop()
    store.report('a', v(100))
    expect(fn).not.toHaveBeenCalled()
  })
})
