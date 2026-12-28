import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { usePanel, type PanelTabId } from './usePanel'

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

  test('タブは 2 つ（「一覧」「詳細」）。「管理」「足す」のタブは無い（管理はモーダルへ、足すは一覧の上の入力へ移した）', () => {
    const ids: PanelTabId[] = ['selection', 'list']
    // @ts-expect-error 「管理」のタブは無い
    const manage: PanelTabId = 'manage'
    // @ts-expect-error 「足す」のタブは無い
    const add: PanelTabId = 'add'
    expect(ids).toHaveLength(2)
    expect(ids).not.toContain(manage)
    expect(ids).not.toContain(add)
  })

  test('はじめは開いていて、狭い幅のタブは「一覧」（何も選んでいないと「詳細」は空のため）。広い幅の上の段は、いつも「一覧」', () => {
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(true)
    expect(result.current.tab).toBe('list')
    expect(result.current).not.toHaveProperty('upper')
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

  test('広い幅の reveal(\'selection\') は、たたんであれば開くだけ（狭い幅のタブは変えない）', () => {
    localStorage.setItem('cx.panel', 'closed')
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('selection'))
    expect(result.current.tab).toBe('list')
    expect(result.current.open).toBe(true)
    expect(localStorage.getItem('cx.panel')).toBe('open')
  })

  test('reveal(\'list\') は、どちらの幅でも「一覧」にして開く', () => {
    stubWidth(true)
    const { result } = renderHook(() => usePanel())
    act(() => result.current.reveal('selection'))
    expect(result.current.tab).toBe('selection')
    act(() => result.current.reveal('list'))
    expect(result.current.tab).toBe('list')
    expect(result.current.open).toBe(true)
    vi.unstubAllGlobals()
  })

  test('狭い幅の reveal(\'selection\') は、「詳細」に切り替えて開く', () => {
    stubWidth(true)
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('selection'))
    expect(result.current.tab).toBe('selection')
    expect(result.current.open).toBe(true)
    vi.unstubAllGlobals()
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

  test('狭い幅で開いたまま広い側へ移り、また狭い側へ戻ると、狭い幅での開閉に戻る（タブも保つ。端末を回したとき）', () => {
    let narrow = true
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return narrow
      },
      media: query,
      addEventListener: (_: string, f: () => void) => listeners.add(f),
      removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    }))
    localStorage.setItem('cx.panel', 'closed')
    const { result } = renderHook(() => usePanel())
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('selection'))
    const cross = (to: boolean) =>
      act(() => {
        narrow = to
        listeners.forEach((f) => f())
      })
    cross(false)
    // 広い側は、覚えた値（closed）
    expect(result.current.open).toBe(false)
    expect(result.current.tab).toBe('selection')
    cross(true)
    expect(result.current.open).toBe(true)
    expect(result.current.tab).toBe('selection')
    cross(false)
    cross(true)
    // 狭い幅で閉じてから回すと、戻ったときも閉じたまま
    act(() => result.current.setOpen(false))
    cross(false)
    cross(true)
    expect(result.current.open).toBe(false)
    expect(localStorage.getItem('cx.panel')).toBe('closed')
    vi.unstubAllGlobals()
  })
})
