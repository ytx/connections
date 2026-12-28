import { useEffect, useRef } from 'react'

// 確かめの焦点（設定の画面の確かめで共通）。開くと「やめる」へ、閉じると、開いたボタンへ戻す
export function useConfirmFocus(confirming: boolean) {
  const opener = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)
  useEffect(() => {
    if (confirming) cancel.current?.focus()
    else if (wasConfirming.current) opener.current?.focus()
    wasConfirming.current = confirming
  }, [confirming])
  return { opener, cancel }
}
