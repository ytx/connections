import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { usePanel } from './usePanel'

// matchMedia を差し替える（jsdom には無い）。matches が true なら、幅 768 px 未満
function stubWidth(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

describe('usePanel', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('はじめは開いていて、タブは「選択」', () => {
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(true)
    expect(result.current.tab).toBe('selection')
  })

  test('開閉は localStorage（cx.panel）に残り、次に開いたときに使う', () => {
    const first = renderHook(() => usePanel())
    act(() => first.result.current.setOpen(false))
    expect(first.result.current.open).toBe(false)
    expect(localStorage.getItem('cx.panel')).toBe('closed')
    first.unmount()
    const second = renderHook(() => usePanel())
    expect(second.result.current.open).toBe(false)
    act(() => second.result.current.setOpen(true))
    expect(localStorage.getItem('cx.panel')).toBe('open')
  })

  test('壊れた値は「開いている」として読む', () => {
    localStorage.setItem('cx.panel', '{broken')
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(true)
  })

  test('reveal は、タブを替えて、たたんであれば開く', () => {
    localStorage.setItem('cx.panel', 'closed')
    const { result } = renderHook(() => usePanel())
    act(() => result.current.setTab('list'))
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('selection'))
    expect(result.current.tab).toBe('selection')
    expect(result.current.open).toBe(true)
    expect(localStorage.getItem('cx.panel')).toBe('open')
  })

  test('幅 768 px 未満では、閉じた形（タブの帯だけ）で始まり、開閉を覚えない', () => {
    stubWidth(true)
    localStorage.setItem('cx.panel', 'open')
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('list'))
    expect(result.current.open).toBe(true)
    act(() => result.current.setOpen(false))
    expect(localStorage.getItem('cx.panel')).toBe('open')
  })
})

describe('usePanel と幅の境目', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('狭い側へまたぐと閉じ、広い側へ戻ると、覚えた値に戻る', () => {
    let narrow = false
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return narrow
      },
      media: query,
      addEventListener: (_: string, f: () => void) => listeners.add(f),
      removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    }))
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(true)
    act(() => {
      narrow = true
      listeners.forEach((f) => f())
    })
    expect(result.current.open).toBe(false)
    act(() => {
      narrow = false
      listeners.forEach((f) => f())
    })
    expect(result.current.open).toBe(true)
  })
})
