import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { messageFor } from './api/session'
import { codeOf, forgetUserData } from './app/queryClient'
import LoadBoundary from './app/LoadBoundary'
import { AppRoutes } from './app/routes'
import { useMe } from './app/useMe'
import { withoutModal } from './app/useModal'
import Welcome from './auth/Welcome'

// 公開リンクの画面（設計書 5.19）。開いたときに読み込む（最初に読み込む JavaScript に入れない）
const SharedApp = lazy(() => import('./shared/SharedApp'))

// 道が /s/ で始まれば、公開リンクの画面。鍵を使う API（/api/me など）を呼ばないよう、利用者の部分（SignedApp）を描かない
export default function App() {
  const { pathname } = useLocation()
  if (pathname.startsWith('/s/')) {
    return (
      <LoadBoundary message="ページを表示できませんでした">
        <Suspense fallback={<p>読み込み中…</p>}>
          <SharedApp />
        </Suspense>
      </LoadBoundary>
    )
  }
  return <SignedApp />
}

// 利用者の画面（鍵で、いまの利用者を確かめる。案内の画面、または、ログインしているときの枠）
function SignedApp() {
  const client = useQueryClient()
  const me = useMe()
  const userId = me.data?.user?.public_id ?? null

  // 利用者が変わったら（退会、鍵の切れ、復元で別の利用者に）、前の利用者のデータを捨てる。
  // ページが外れた後（この effect の時点）に捨てるので、捨てた問い合わせが取り直されることはない
  const prevUserId = useRef(userId)
  // 利用者が変わったら、URL の ?m= を外す（前の利用者のモーダルを、次の利用者で開かない）
  const location = useLocation()
  const navigate = useNavigate()
  const where = useRef(location)
  useEffect(() => {
    where.current = location
  })
  // 別の利用者に直接替わった（設定からの復元、別のタブ）：/ へ移り終えるまで、ページ（AppRoutes）を外す。
  // 前の利用者のページを、前のデータのまま、新しい利用者の鍵で描かない（描く中で、前の値と比べて決める）
  const [shown, setShown] = useState(userId)
  const [switching, setSwitching] = useState(false)
  if (userId !== shown) {
    setShown(userId)
    setSwitching(shown !== null && userId !== null)
  }
  useEffect(() => {
    const prev = prevUserId.current
    prevUserId.current = userId
    // 案内の画面から入った・同じ利用者・別の利用者に直接替わった（下の effect）
    if (prev === null || prev === userId || userId !== null) return
    if (new URLSearchParams(where.current.search).has('m')) void navigate(withoutModal(where.current), { replace: true })
    forgetUserData(client)
  }, [client, userId, navigate])
  // 替わっている間：/ へ移る（/ が、新しい利用者の最後の図へ送る）。移り終えたら、前の利用者の問い合わせ
  // （ページが外れて、どれも使われていない）を捨てて、ページを戻す
  useEffect(() => {
    if (!switching) return
    if (location.pathname !== '/' || location.search !== '') {
      void navigate('/', { replace: true })
      return
    }
    forgetUserData(client)
    // 捨てるのは、ページを戻す前でなければならない（戻った / が、前の利用者の場所の一覧を読まないように）。
    // 描く中では捨てられないので、ここで戻す
    // oxlint-disable-next-line react/set-state-in-effect
    setSwitching(false)
  }, [client, switching, location, navigate])

  if (!me.data) {
    if (me.isFetching || me.isPending) {
      return (
        <main>
          <h1>connections</h1>
          <p>確認中…</p>
        </main>
      )
    }
    return (
      <main>
        <h1>connections</h1>
        <p role="alert">{messageFor(codeOf(me.error))}</p>
        <button type="button" onClick={() => void me.refetch()}>
          やり直す
        </button>
      </main>
    )
  }

  if (!me.data.user) return <Welcome accountsOpen={me.data.accounts_open} />
  if (switching) {
    return (
      <main>
        <h1>connections</h1>
        <p>切り替えています…</p>
      </main>
    )
  }
  return <AppRoutes />
}
