import { useEffect } from 'react'

// 通信がない間（端末の控えを出している、または控えにも無くて出せない）、ブラウザが通信の戻りを知らせたら（online）、取り直す。
// 取り直した応答がサーバから届けば、控えの印が消え、いつもの形に戻る（設計書 5.19）。
// 問い合わせの取り直し（TanStack Query の refetchOnReconnect）は、通信がない状態で開いた画面では動かない
// （ページを開いたときは「通信がある」とみなし、戻りの知らせを、変化として受け取らない）ので、ここで行う
export function useRefetchWhenOnline(active: boolean, refetch: () => unknown): void {
  useEffect(() => {
    if (!active) return
    const onOnline = () => void refetch()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [active, refetch])
}
