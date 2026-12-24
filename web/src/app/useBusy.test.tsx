import { act, renderHook } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { useBusy } from './useBusy'

// 外から終わらせられる Promise
function deferred() {
  let resolve!: () => void
  let reject!: (e: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useBusy', () => {
  test('同じ瞬間に run を 2 回呼んでも、fn は 1 回だけ。終わった後は、もう一度呼べる', async () => {
    const { result } = renderHook(() => useBusy())
    const d = deferred()
    const fn = vi.fn(() => d.promise)
    let first!: Promise<void>
    let second!: Promise<void>
    act(() => {
      // 描き直しを待たずに、続けて呼ぶ
      first = result.current.run(fn)
      second = result.current.run(fn)
    })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(result.current.busy).toBe(true)
    await second
    await act(async () => {
      d.resolve()
      await first
    })
    expect(result.current.busy).toBe(false)

    const again = vi.fn(() => Promise.resolve())
    await act(() => result.current.run(again))
    expect(again).toHaveBeenCalledTimes(1)
  })

  test('fn が失敗しても、busy は false に戻り、次を呼べる', async () => {
    const { result } = renderHook(() => useBusy())
    const d = deferred()
    let running!: Promise<void>
    act(() => {
      running = result.current.run(() => d.promise)
    })
    expect(result.current.busy).toBe(true)
    await act(async () => {
      d.reject(new Error('失敗'))
      await running
    })
    expect(result.current.busy).toBe(false)

    const again = vi.fn(() => Promise.resolve())
    await act(() => result.current.run(again))
    expect(again).toHaveBeenCalledTimes(1)
  })
})
