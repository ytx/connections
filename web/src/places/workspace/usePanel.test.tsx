import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { OPEN_TAB } from '../../app/lastOpened'
import { usePanel, type PanelTabId } from './usePanel'

// 履歴の state（古い URL から送られたときの、開くタブの印）を持たせて描く
const at =
  (state: unknown = null) =>
  ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[{ pathname: '/places/1', state }]}>{children}</MemoryRouter>
const wrapper = at()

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

  test('タブは 3 つ（「一覧」「足す」「詳細」）。「管理」のタブは無い（モーダルへ移した）', () => {
    const ids: PanelTabId[] = ['selection', 'list', 'add']
    // @ts-expect-error 「管理」のタブは無い
    const manage: PanelTabId = 'manage'
    expect(ids).toHaveLength(3)
    expect(ids).not.toContain(manage)
  })

  test('はじめは開いていて、上の段のタブは「一覧」。狭い幅のタブも「一覧」（何も選んでいないと「詳細」は空のため）', () => {
    const { result } = renderHook(() => usePanel(), { wrapper })
    expect(result.current.open).toBe(true)
    expect(result.current.upper).toBe('list')
    expect(result.current.tab).toBe('list')
  })

  test('開閉は localStorage（cx.panel）に残り、次に開いたときに使う', () => {
    const first = renderHook(() => usePanel(), { wrapper })
    act(() => first.result.current.setOpen(false))
    expect(first.result.current.open).toBe(false)
    expect(localStorage.getItem('cx.panel')).toBe('closed')
    first.unmount()
    const second = renderHook(() => usePanel(), { wrapper })
    expect(second.result.current.open).toBe(false)
    act(() => second.result.current.setOpen(true))
    expect(localStorage.getItem('cx.panel')).toBe('open')
  })

  test('壊れた値は「開いている」として読む', () => {
    localStorage.setItem('cx.panel', '{broken')
    const { result } = renderHook(() => usePanel(), { wrapper })
    expect(result.current.open).toBe(true)
  })

  test('広い幅の reveal(\'selection\') は、たたんであれば開くだけ（上の段のタブも、狭い幅のタブも変えない）', () => {
    localStorage.setItem('cx.panel', 'closed')
    const { result } = renderHook(() => usePanel(), { wrapper })
    act(() => result.current.setUpper('add'))
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('selection'))
    expect(result.current.upper).toBe('add')
    expect(result.current.tab).toBe('list')
    expect(result.current.open).toBe(true)
    expect(localStorage.getItem('cx.panel')).toBe('open')
  })

  test('reveal(\'add\') は、どちらの幅でも「足す」（上の段も、狭い幅のタブも）', () => {
    const { result } = renderHook(() => usePanel(), { wrapper })
    act(() => result.current.reveal('add'))
    expect(result.current.upper).toBe('add')
    expect(result.current.tab).toBe('add')
  })

  test('狭い幅の reveal(\'selection\') は、「詳細」に切り替えて開く（上の段のタブは変えない）', () => {
    stubWidth(true)
    const { result } = renderHook(() => usePanel(), { wrapper })
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('selection'))
    expect(result.current.tab).toBe('selection')
    expect(result.current.upper).toBe('list')
    expect(result.current.open).toBe(true)
    vi.unstubAllGlobals()
  })

  test('幅 768 px 未満では、閉じた形（タブの帯だけ）で始まり、開閉を覚えない', () => {
    stubWidth(true)
    localStorage.setItem('cx.panel', 'open')
    const { result } = renderHook(() => usePanel(), { wrapper })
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
    const { result } = renderHook(() => usePanel(), { wrapper })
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
    const { result } = renderHook(() => usePanel(), { wrapper })
    expect(result.current.open).toBe(false)
    act(() => result.current.reveal('add'))
    const cross = (to: boolean) =>
      act(() => {
        narrow = to
        listeners.forEach((f) => f())
      })
    cross(false)
    // 広い側は、覚えた値（closed）
    expect(result.current.open).toBe(false)
    expect(result.current.tab).toBe('add')
    cross(true)
    expect(result.current.open).toBe(true)
    expect(result.current.tab).toBe('add')
    // 上の段のタブと、狭い幅のタブは、それぞれ保つ（狭い幅で「詳細」、広い幅で「足す」）
    act(() => result.current.reveal('selection'))
    cross(false)
    expect(result.current.upper).toBe('add')
    act(() => result.current.setUpper('list'))
    cross(true)
    expect(result.current.tab).toBe('selection')
    cross(false)
    expect(result.current.upper).toBe('list')
    cross(true)
    // 狭い幅で閉じてから回すと、戻ったときも閉じたまま
    act(() => result.current.setOpen(false))
    cross(false)
    cross(true)
    expect(result.current.open).toBe(false)
    expect(localStorage.getItem('cx.panel')).toBe('closed')
    vi.unstubAllGlobals()
  })

  test('古い URL（/definitions、/catalog）から送られた（履歴の state に「足す」の印）ときは、「足す」のタブを開いた形で始める', () => {
    localStorage.setItem('cx.panel', 'closed')
    const { result } = renderHook(() => usePanel(), { wrapper: at({ [OPEN_TAB]: 'add' }) })
    expect(result.current.tab).toBe('add')
    expect(result.current.upper).toBe('add')
    expect(result.current.open).toBe(true)
  })

  test('幅 768 px 未満でも、「足す」の印があれば、引き出した形で始める', () => {
    stubWidth(true)
    const { result } = renderHook(() => usePanel(), { wrapper: at({ [OPEN_TAB]: 'add' }) })
    expect(result.current.tab).toBe('add')
    expect(result.current.open).toBe(true)
    vi.unstubAllGlobals()
  })
})
