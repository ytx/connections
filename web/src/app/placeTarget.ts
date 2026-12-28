import { useEffect, useRef } from 'react'
import type { Summary } from '../definitions/types'
import type { Outcome } from '../places/outcome'

// いま開いている図（結線図と配置図）が、「この定義で実物を作って、図に置く」関数を届け出る所（設計書 5.17）。
// 定義の登録のモーダル（「保存して置く」）が、保存の後に読む。モーダル（AppShell の Modals）と図のページ（Outlet の中）は、
// React の木で兄弟なので、context ではなく、モジュールの変数に持つ（Provider を入口の枠に置かずに済む。
// このファイルは、図のページと、定義のモーダルの側だけが読む。最初に読み込む JavaScript には入らない）
export type PlaceFn = (d: Summary) => Promise<Outcome>

let target: PlaceFn | null = null

export function register(fn: PlaceFn | null): void {
  target = fn
}

export function current(): PlaceFn | null {
  return target
}

// 図のページが、開いている間だけ届け出る。描き直すたびに替わる関数は、いちばん新しいものを呼ぶ。
// 無くなるときは、自分の届け出のときだけ外す（後から別のページが届け出ていれば、そのまま）。
// null なら届け出ない（読み取り専用の図は、置けない）
export function usePlaceTarget(fn: PlaceFn | null): void {
  const latest = useRef(fn)
  useEffect(() => {
    latest.current = fn
  })
  const enabled = fn !== null
  useEffect(() => {
    if (!enabled) return
    const mine: PlaceFn = (d) => latest.current!(d)
    register(mine)
    return () => {
      if (target === mine) register(null)
    }
  }, [enabled])
}

// 「保存して置く」で置けた知らせ（定義の題名）。一覧の上の入力（AddBox）が受け取って、「○○ を足しました」を出す
const listeners = new Set<(title: string) => void>()

export function announcePlaced(title: string): void {
  for (const l of listeners) l(title)
}

// 受け取りを始める。戻り値は、やめる関数
export function onPlaced(listener: (title: string) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
