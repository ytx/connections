import { useCallback, useState } from 'react'

// 欄の値。サーバの値（server）を出し、利用者が書き換えたら、その内容（下書き）を出す。
// 取り直しでサーバの値が変わっても、下書きは消さない（入力の途中を消さない）。書き換えていなければ、新しい値を出す。
// saved(sent)：送った内容が保存されたとき。下書きが送った内容のままなら下書きを捨てる（送った後に書き足していれば残す）。
// 取り直しが届くまでは、送った内容を出し続ける（元の値に一度戻って見えないように）
export function useDraft(server: string) {
  const [draft, setDraft] = useState<string | null>(null)
  const [sent, setSent] = useState<{ value: string; over: string } | null>(null)
  const pending = sent !== null && sent.over === server ? sent.value : null
  const value = draft ?? pending ?? server
  const saved = useCallback(
    (value: string) => {
      setSent({ value, over: server })
      setDraft((d) => (d === value ? null : d))
    },
    [server],
  )
  return { value, set: setDraft, saved }
}
