// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { applyTheme, readTheme, toggleTheme, useTheme } from './theme'

const root = () => document.documentElement

// OS の配色を差し替える（jsdom には matchMedia が無い）
function stubOsTheme(dark: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' ? dark : false, media: q }))
}

// localStorage を、読む・書くたびに例外を投げるものに差し替える（使えない設定のブラウザ）
function stubBrokenStorage() {
  const fail = () => {
    throw new Error('SecurityError')
  }
  vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail, clear: fail })
}

describe('配色の切り替え', () => {
  beforeEach(() => {
    localStorage.clear()
    root().removeAttribute('data-theme')
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
    root().removeAttribute('data-theme')
  })

  test('cx.theme が無いときは「端末に合わせる」で、属性を付けない', () => {
    expect(readTheme()).toBe('system')
    applyTheme(readTheme())
    expect(root().hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem('cx.theme')).toBeNull()
  })

  test('cx.theme が dark なら、data-theme="dark" を付ける', () => {
    localStorage.setItem('cx.theme', 'dark')
    expect(readTheme()).toBe('dark')
    applyTheme(readTheme())
    expect(root().getAttribute('data-theme')).toBe('dark')
  })

  test('light を選ぶと覚えて data-theme="light"、端末に合わせると、覚えた値と属性を外す', () => {
    applyTheme('light')
    expect(localStorage.getItem('cx.theme')).toBe('light')
    expect(root().getAttribute('data-theme')).toBe('light')
    applyTheme('system')
    expect(localStorage.getItem('cx.theme')).toBeNull()
    expect(root().hasAttribute('data-theme')).toBe(false)
  })

  test('知らない値は「端末に合わせる」として読む', () => {
    localStorage.setItem('cx.theme', 'sepia')
    expect(readTheme()).toBe('system')
    applyTheme(readTheme())
    expect(root().hasAttribute('data-theme')).toBe(false)
  })

  test('localStorage が使えなくても落ちず、属性は付け替える', () => {
    stubBrokenStorage()
    expect(readTheme()).toBe('system')
    expect(() => applyTheme('dark')).not.toThrow()
    expect(root().getAttribute('data-theme')).toBe('dark')
    expect(() => applyTheme('system')).not.toThrow()
    expect(root().hasAttribute('data-theme')).toBe(false)
  })

  test('useTheme は、覚えた値で始まり、選ぶと画面と覚えた値を変える', () => {
    localStorage.setItem('cx.theme', 'light')
    const { result } = renderHook(() => useTheme())
    expect(result.current[0]).toBe('light')
    act(() => result.current[1]('dark'))
    expect(result.current[0]).toBe('dark')
    expect(root().getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('cx.theme')).toBe('dark')
  })

  test('toggleTheme：選んだ配色の反対を覚える（ライト → ダーク → ライト）', () => {
    applyTheme('light')
    toggleTheme()
    expect(root().getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('cx.theme')).toBe('dark')
    toggleTheme()
    expect(root().getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem('cx.theme')).toBe('light')
  })

  test('toggleTheme：OS に合わせているときは、OS の配色の反対', () => {
    stubOsTheme(true)
    toggleTheme()
    expect(localStorage.getItem('cx.theme')).toBe('light')
    expect(root().getAttribute('data-theme')).toBe('light')
    applyTheme('system')
    stubOsTheme(false)
    toggleTheme()
    expect(localStorage.getItem('cx.theme')).toBe('dark')
  })

  test('toggleTheme：覚えられなくても、見えている配色の反対に替える', () => {
    stubOsTheme(false)
    stubBrokenStorage()
    toggleTheme()
    expect(root().getAttribute('data-theme')).toBe('dark')
    toggleTheme()
    expect(root().getAttribute('data-theme')).toBe('light')
  })
})
