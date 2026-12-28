import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { createLaneStore, LaneContext, useLane, type LaneStore } from './laneStore'
import type { Vertical } from './route'

const v = (x: number, y0 = 0, y1 = 80): Vertical => ({ index: 1, x, y0, y1, top: -1 })

describe('useLane', () => {
  function withStore(store: LaneStore) {
    return ({ children }: { children: ReactNode }) => <LaneContext value={store}>{children}</LaneContext>
  }

  test('描いた後に届け出て、自分の車線を返す。外れると届け出を消す', () => {
    const store = createLaneStore()
    const wrapper = withStore(store)
    const a = renderHook(() => useLane('a', v(100)), { wrapper })
    const b = renderHook(() => useLane('b', v(100)), { wrapper })
    expect(a.result.current).toBe(-4)
    expect(b.result.current).toBe(4)
    b.unmount()
    expect(a.result.current).toBe(0)
    expect(store.laneOf('b')).toBe(0)
  })

  test('自分の車線が変わらない線は、描き直さない。同じ値を届け直しても、回り続けない', () => {
    const store = createLaneStore()
    const wrapper = withStore(store)
    let rendersA = 0
    let rendersC = 0
    const a = renderHook(({ x }) => {
      rendersA++
      return useLane('a', v(x))
    }, { wrapper, initialProps: { x: 100 } })
    renderHook(() => useLane('b', v(100)), { wrapper })
    // c は離れた所（ほかの線と組にならない）
    renderHook(() => {
      rendersC++
      return useLane('c', v(500))
    }, { wrapper })
    const a0 = rendersA
    const c0 = rendersC
    // a の縦の線分が少し動く（組も順も変わらない）：a は props で 1 回描くだけ、c は描き直さない
    a.rerender({ x: 102 })
    expect(a.result.current).toBe(-4)
    expect(rendersA).toBe(a0 + 1)
    expect(rendersC).toBe(c0)
    // 同じ値で描き直しても、届け出は知らせを飛ばさない
    const fn = vi.fn()
    store.subscribe(fn)
    a.rerender({ x: 102 })
    expect(fn).not.toHaveBeenCalled()
  })

  test('null（縦の線分が無い・箱の大きさがまだ分からない）は 0 で、ほかの線の組に入らない', () => {
    const store = createLaneStore()
    const wrapper = withStore(store)
    const a = renderHook(() => useLane('a', null), { wrapper })
    const b = renderHook(() => useLane('b', v(100)), { wrapper })
    expect(a.result.current).toBe(0)
    expect(b.result.current).toBe(0)
  })

  test('縦の線分が消えると（null に変わると）、残りの線は 0 に戻る', () => {
    const store = createLaneStore()
    const wrapper = withStore(store)
    const a = renderHook(({ on }) => useLane('a', on ? v(100) : null), { wrapper, initialProps: { on: true } })
    const b = renderHook(() => useLane('b', v(100)), { wrapper })
    expect(b.result.current).toBe(4)
    act(() => a.rerender({ on: false }))
    expect(b.result.current).toBe(0)
  })

  test('LaneContext が無ければ 0（落ちない）', () => {
    const { result } = renderHook(() => useLane('a', v(100)))
    expect(result.current).toBe(0)
  })
})
