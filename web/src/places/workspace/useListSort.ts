import { useCallback, useState } from 'react'
import type { ListSort } from '../listRows'

// 一覧の並べ替えを覚えるキー。値は name か kind（結線図と配置図で共通。設計書 5.15）
const KEY = 'cx.list.sort'

// 覚えた値を読む。kind のときだけ種類の順（無い値、壊れた値、読めないときは、名前の順）
function readSort(): ListSort {
  try {
    return localStorage.getItem(KEY) === 'kind' ? 'kind' : 'name'
  } catch {
    return 'name'
  }
}

// 一覧の並べ替え（名前｜種類）。替えると覚える
export function useListSort(): [ListSort, (sort: ListSort) => void] {
  const [sort, setSortState] = useState<ListSort>(readSort)
  const setSort = useCallback((next: ListSort) => {
    setSortState(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // 覚えられなくても、並べ替えはできる
    }
  }, [])
  return [sort, setSort]
}
