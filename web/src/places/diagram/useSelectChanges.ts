import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { nodeId, type Selection } from './model'

export function useSelectChanges(onSelectionChange: Dispatch<SetStateAction<Selection | null>>) {
  // 選択の変化を、ページの selection に伝える。選ばれたものがあれば、それ（いくつもなら最後のもの）。
  // 選ばれていたものが外れただけなら、なし。箱と線の変化は別々に来るので、いまの値から決める
  const ref = useRef(onSelectionChange)
  useEffect(() => {
    ref.current = onSelectionChange
  }, [onSelectionChange])
  return useCallback(
    (changes: { id: string; selected: boolean }[], toSelection: (id: string) => Selection | null) => {
      if (changes.length === 0) return
      const picked = changes.filter((c) => c.selected).map((c) => toSelection(c.id)).filter((x) => x !== null)
      const dropped = new Set(changes.filter((c) => !c.selected).map((c) => c.id))
      ref.current((current) => {
        if (picked.length > 0) return picked[picked.length - 1]
        if (current === null) return null
        const id = current.type === 'item' ? nodeId(current.itemId) : current.key
        return dropped.has(id) ? null : current
      })
    },
    [],
  )
}
