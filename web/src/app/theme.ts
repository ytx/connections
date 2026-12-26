import { useCallback, useState } from 'react'

// 配色。system は「端末に合わせる」（設計書 5.14）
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

// いまの配色と、選ぶ関数（アバターのメニューが使う）
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(readTheme)
  const setTheme = useCallback((t: Theme) => {
    applyTheme(t)
    setThemeState(t)
  }, [])
  return [theme, setTheme]
}
