import { useCallback, useRef, useState } from 'react'

// 送っている最中の印。二重の送信を防ぐ。
// 「送っている最中」は ref で持つので、描き直しの前に来た 2 回目の呼び出しにも効く。
// busy は、ボタンの無効化（見た目）に使う。
// fn の失敗は、ここでは握りつぶす（誤りの表示は、呼んだ側が mutation の error などで行う）
export function useBusy(): { busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> } {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await fn()
    } catch {
      // 呼んだ側が扱う
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  return { busy, run }
}
