import { useCallback, useState } from 'react'

// 配色。system は「OS に合わせる」（設計書 5.14、5.16）
export type Theme = 'system' | 'light' | 'dark'

// 選んだ配色を覚えるキー。値は light か dark。端末に合わせるときは、覚えない
const KEY = 'cx.theme'

// 覚えた配色を読む。無い値、知らない値、読めないときは、端末に合わせる
export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

// 配色を覚えて、<html data-theme> を付ける（端末に合わせるときは外す）。
// 色は index.css が color-scheme と light-dark() で決める。覚えられなくても、画面の配色は変える
export function applyTheme(t: Theme): void {
  const root = document.documentElement
  if (t === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', t)
  try {
    if (t === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, t)
  } catch {
    // 覚えられないときは、このページを開いている間だけ効く
  }
}

// いま見えている配色（選んだ配色。OS に合わせているときは、OS の配色）。メニューの配色のボタンの、アイコンと読み上げの名前に使う
export function visibleTheme(): 'light' | 'dark' {
  const t = document.documentElement.getAttribute('data-theme')
  if (t === 'light' || t === 'dark') return t
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

// いま見えている配色の反対を選んで覚える（メニューの配色のボタン。OS に合わせているときは、OS の配色の反対）
export function toggleTheme(): void {
  applyTheme(visibleTheme() === 'dark' ? 'light' : 'dark')
}

// いまの配色と、選ぶ関数（設定の「OS に合わせる」が使う）
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(readTheme)
  const setTheme = useCallback((t: Theme) => {
    applyTheme(t)
    setThemeState(t)
  }, [])
  return [theme, setTheme]
}
