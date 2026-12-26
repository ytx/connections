import { useMutation, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { messageFor, signInWithGoogle, type Me, type User } from './api/session'
import { Release } from './app/Release'
import { codeOf, forgetUserData } from './app/queryClient'
import { AppRoutes } from './app/routes'
import { meKey, useMe } from './app/useMe'
import { withoutModal } from './app/useModal'
import SignIn from './auth/SignIn'

// 本番のビルドからは、部品ごと落ちる
const DevSignIn = import.meta.env.DEV ? lazy(() => import('./auth/DevSignIn')) : null

// ログインしていないときの画面。URL は変えないので、ログインすると、そのパスの画面が出る
function SignedOut({ me }: { me: Me }) {
  const client = useQueryClient()
  const [notice, setNotice] = useState<string | null>(null)
  const signedIn = (user: User) => {
    setNotice(null)
    client.setQueryData<Me>(meKey, (m) => (m ? { ...m, user } : m))
  }
  const google = useMutation({
    mutationFn: (credential: string) => signInWithGoogle(credential),
    onMutate: () => setNotice(null),
    onSuccess: signedIn,
    onError: (e) => setNotice(messageFor(codeOf(e))),
  })

  return (
    <main>
      {/* 見出しは読み上げのために残し、目には、ログインの画面のロゴを見せる */}
      <h1 className="visually-hidden">connections</h1>
      {notice && (
        <p role="alert" className="error">
          {notice}
        </p>
      )}
      <SignIn clientId={me.google_client_id} busy={google.isPending} onCredential={(c) => google.mutate(c)} />
      {DevSignIn && me.dev_login && (
        <Suspense fallback={null}>
          <DevSignIn onSignedIn={signedIn} onError={(code) => setNotice(messageFor(code))} />
        </Suspense>
      )}
      <Release />
    </main>
  )
}

export default function App() {
  const client = useQueryClient()
  const me = useMe()
  const userId = me.data?.user?.id ?? null

  // 利用者が変わったら（ログアウト、退会、ログインの切れ）、前の利用者のデータを捨てる。
  // ページが外れた後（この effect の時点）に捨てるので、捨てた問い合わせが取り直されることはない。
  // 別のタブでログインし直して、ほかの利用者に直接替わったときは、ページが外れないので、
  // いま使われている問い合わせも古い扱いにして、新しい利用者として取り直す
  const prevUserId = useRef(userId)
  // ログアウト・退会・ログインの切れの後、URL の ?m= を外す（ログインし直したとき、モーダルがいきなり開かない）
  const location = useLocation()
  const navigate = useNavigate()
  const where = useRef(location)
  useEffect(() => {
    where.current = location
  })
  useEffect(() => {
    const prev = prevUserId.current
    prevUserId.current = userId
    if (prev === null || prev === userId) return
    if (userId === null && new URLSearchParams(where.current.search).has('m')) {
      void navigate(withoutModal(where.current), { replace: true })
    }
    forgetUserData(client)
    if (userId !== null) void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] })
  }, [client, userId, navigate])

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

  if (!me.data.user) return <SignedOut me={me.data} />
  return <AppRoutes />
}
