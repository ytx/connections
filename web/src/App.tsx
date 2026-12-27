import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { messageFor } from './api/session'
import { codeOf, forgetUserData } from './app/queryClient'
import { AppRoutes } from './app/routes'
import { meKey, useMe } from './app/useMe'
import { withoutModal } from './app/useModal'
import Welcome from './auth/Welcome'

// 利用者ごとの問い合わせ（me のほか、すべて）
const userKeys = (q: { queryKey: readonly unknown[] }) => q.queryKey[0] !== meKey[0]

export default function App() {
  const client = useQueryClient()
  const me = useMe()
  const userId = me.data?.user?.public_id ?? null

  // 利用者が変わったら（退会、鍵の切れ、復元で別の利用者に）、前の利用者のデータを捨てる。
  // ページが外れた後（この effect の時点）に捨てるので、捨てた問い合わせが取り直されることはない。
  // 復元や別のタブで、ほかの利用者に直接替わったときは、ページが外れないので、/ へ移り、移り終えた所で捨てる（下）
  const prevUserId = useRef(userId)
  // 利用者が変わったら、URL の ?m= を外す（前の利用者のモーダルを、次の利用者で開かない）。
  // 別の利用者に直接替わったときは、/ へ移る
  const location = useLocation()
  const navigate = useNavigate()
  const where = useRef(location)
  // 別の利用者に直接替わって、/ へ移っている最中か
  const switching = useRef(false)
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
      // まだ描かれていない、古い場所のことがあるので、それを元にしない。
      // いま使われている問い合わせは、古い扱いにするだけで、打ち直さない（前の利用者の場所を、新しい利用者の鍵で
      // 問い合わせても 404 になるだけ）。/ へ移り終えたら、捨てて読み直す（下の effect）
      switching.current = true
      void client.invalidateQueries({ predicate: userKeys, refetchType: 'none' })
      void navigate('/', { replace: true })
    } else if (new URLSearchParams(where.current.search).has('m')) {
      void navigate(withoutModal(where.current), { replace: true })
    }
    forgetUserData(client)
  }, [client, userId, navigate])
  // / へ移り終えた（?m= も無い）：前のページの問い合わせは使われなくなったので捨て、/ で使う問い合わせを、新しい利用者として読み直す
  useEffect(() => {
    if (!switching.current || location.pathname !== '/' || new URLSearchParams(location.search).has('m')) return
    switching.current = false
    forgetUserData(client)
    void client.invalidateQueries({ predicate: userKeys })
  }, [client, location])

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
