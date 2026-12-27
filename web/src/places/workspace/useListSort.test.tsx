import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useListSort } from './useListSort'

describe('useListSort', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  test('最初は名前の順', () => {
    const { result } = renderHook(() => useListSort())
    expect(result.current[0]).toBe('name')
  })

  test('替えると覚える（cx.list.sort）。次に使うときも、その並び', () => {
    const { result, unmount } = renderHook(() => useListSort())
    act(() => result.current[1]('kind'))
    expect(result.current[0]).toBe('kind')
    expect(localStorage.getItem('cx.list.sort')).toBe('kind')
    unmount()
    expect(renderHook(() => useListSort()).result.current[0]).toBe('kind')
  })

  test('壊れた値は名前の順', () => {
    localStorage.setItem('cx.list.sort', 'size')
    expect(renderHook(() => useListSort()).result.current[0]).toBe('name')
  })

  test('localStorage が読めない・書けなくても落ちない', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('使えません')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('使えません')
    })
    const { result } = renderHook(() => useListSort())
    expect(result.current[0]).toBe('name')
    act(() => result.current[1]('kind'))
    expect(result.current[0]).toBe('kind')
  })
})
