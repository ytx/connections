import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { clamp, useStoredSize } from './useResize'

const valid = (n: number) => n >= 240 && n <= 2400

describe('useStoredSize', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  test('値が無ければ、最初の値', () => {
    const { result } = renderHook(() => useStoredSize('cx.test', 360, valid))
    expect(result.current[0]).toBe(360)
  })

  test.each(['abc', '-5', '100', '5000', '', 'NaN', 'Infinity'])('読めない・範囲の外の値（%s）は、最初の値', (raw) => {
    localStorage.setItem('cx.test', raw)
    const { result } = renderHook(() => useStoredSize('cx.test', 360, valid))
    expect(result.current[0]).toBe(360)
  })

  test('覚えた値を読む。書くと localStorage に入る', () => {
    localStorage.setItem('cx.test', '500')
    const { result } = renderHook(() => useStoredSize('cx.test', 360, valid))
    expect(result.current[0]).toBe(500)
    act(() => result.current[1](420))
    expect(result.current[0]).toBe(420)
    expect(localStorage.getItem('cx.test')).toBe('420')
  })

  test('最初の値に戻すと、キーを消す', () => {
    localStorage.setItem('cx.test', '500')
    const { result } = renderHook(() => useStoredSize('cx.test', 360, valid))
    act(() => result.current[2]())
    expect(result.current[0]).toBe(360)
    expect(localStorage.getItem('cx.test')).toBeNull()
  })

  test('localStorage が投げても落ちない（読めなければ最初の値。書けなくても値は変わる）', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const { result } = renderHook(() => useStoredSize('cx.test', 360, valid))
    expect(result.current[0]).toBe(360)
    act(() => result.current[1](480))
    expect(result.current[0]).toBe(480)
    act(() => result.current[2]())
    expect(result.current[0]).toBe(360)
  })
})

describe('clamp', () => {
  test('範囲に収める', () => {
    expect(clamp(100, 240, 600)).toBe(240)
    expect(clamp(700, 240, 600)).toBe(600)
    expect(clamp(400, 240, 600)).toBe(400)
  })

  test('上限が下限より小さいときは、下限', () => {
    expect(clamp(400, 240, 200)).toBe(240)
  })
})
