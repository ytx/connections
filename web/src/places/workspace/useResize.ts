import { useCallback, useState, useSyncExternalStore } from 'react'

// 範囲に収める（覚えた値は変えない。描くときに使う）。上限が下限より小さいときは、下限
export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(n, max))
}

// 覚えた値を読む。無い・数でない・範囲の外（valid が偽）・読めないときは null
function read(key: string, valid: (n: number) => boolean): number | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null || raw.trim() === '') return null
    const n = Number(raw)
    return Number.isFinite(n) && valid(n) ? n : null
  } catch {
    return null
  }
}

// 端末ごとに覚える大きさ（パネルの幅、上下の分け方。設計書 5.14「境目のドラッグ」）。key は localStorage のキー。
// 読めない・範囲の外の値は initial。書くと覚える（覚えられなくても、値は変わる）。
// 3 つ目は、最初の値に戻す（キーを消す）
export function useStoredSize(key: string, initial: number, valid: (n: number) => boolean): [number, (n: number) => void, () => void] {
  const [value, setValue] = useState(() => read(key, valid) ?? initial)
  const set = useCallback(
    (n: number) => {
      setValue(n)
      try {
        localStorage.setItem(key, String(n))
      } catch {
        // 覚えられなくても、大きさは変えられる
      }
    },
    [key],
  )
  const reset = useCallback(() => {
    setValue(initial)
    try {
      localStorage.removeItem(key)
    } catch {
      // 消せなくても、最初の値に戻す
    }
  }, [key, initial])
  return [value, set, reset]
}

function subscribeResize(onChange: () => void) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

// 窓の幅（px）。窓の大きさが変わったら、描き直す
export function useWindowWidth(): number {
  return useSyncExternalStore(subscribeResize, () => window.innerWidth)
}
