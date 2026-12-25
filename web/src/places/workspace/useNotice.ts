import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

type Notice = { text: string; path: string }

// 移ってきた理由の文（部屋や結線図が別の画面で消されていて、入口へ移ったとき。useRecheck が履歴の state で渡す）。
// 受け取ったら（ready：入口から最初の部屋・図へ移る途中でなければ）覚えて、履歴の state は消す（読み込み直しで、また出ないように）。
// 出すのは、受け取ったときのパスにいる間だけ（切り替えたら消え、戻っても出ない）。
// forward は、入口から最初の部屋・図へ移るときに、移った先へ渡す履歴の state
export function useNotice(ready: boolean): { text: string | null; forward: unknown } {
  const location = useLocation()
  const navigate = useNavigate()
  const incoming = (location.state as { notice?: unknown } | null)?.notice
  const [notice, setNotice] = useState<Notice | null>(null)
  if (ready && typeof incoming === 'string' && (notice?.text !== incoming || notice.path !== location.pathname)) {
    setNotice({ text: incoming, path: location.pathname })
  } else if (notice && notice.path !== location.pathname) {
    setNotice(null)
  }
  useEffect(() => {
    if (ready && typeof incoming === 'string') void navigate(location.pathname + location.search, { replace: true, state: null })
  }, [ready, incoming, navigate, location.pathname, location.search])
  return { text: notice && notice.path === location.pathname ? notice.text : null, forward: location.state }
}
