import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { messageFor } from './api/session'
import { codeOf, forgetUserData } from './app/queryClient'
import { AppRoutes } from './app/routes'
import { meKey, useMe } from './app/useMe'
import { withoutModal } from './app/useModal'
import Welcome from './auth/Welcome'

export default function App() {
  const client = useQueryClient()
  const me = useMe()
  const userId = me.data?.user?.public_id ?? null

  // 利用者が変わったら（退会、鍵の切れ、復元で別の利用者に）、前の利用者のデータを捨てる。
  // ページが外れた後（この effect の時点）に捨てるので、捨てた問い合わせが取り直されることはない。
  // 復元や別のタブで、ほかの利用者に直接替わったときは、ページが外れないので、
  // いま使われている問い合わせも古い扱いにして、新しい利用者として取り直す
  const prevUserId = useRef(userId)
  // 利用者が変わったら、URL の ?m= を外す（前の利用者のモーダルを、次の利用者で開かない）。
  // 別の利用者に直接替わったときは、/ へ移る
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
    if (userId !== null) {
      // 別の利用者に直接替わった（設定からの復元、別のタブ）：前の利用者の場所の id を使わないよう、/ へ移る
      // （/ が、新しい利用者の最後の図へ送る）。ここで読む where は、ルーターの移動（transition）が
      // まだ描かれていない、古い場所のことがあるので、それを元にしない
      void navigate('/', { replace: true })
    } else if (new URLSearchParams(where.current.search).has('m')) {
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

  if (!me.data.user) return <Welcome accountsOpen={me.data.accounts_open} />
  return <AppRoutes />
}
