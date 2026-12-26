import { useQuery } from '@tanstack/react-query'
import { Navigate, useLocation } from 'react-router'
import { messageFor } from '../api/session'
import { placeKeys } from '../places/keys'
import { listPlaces } from '../places/placesApi'
import type { Place } from '../places/placeTypes'
import { diagramPath } from '../places/diagram/paths'
import { FROM_LANDING, lastPath, readLast } from './lastOpened'
import { codeOf } from './queryClient'
import { carryModal, formatModal, useModal } from './useModal'

// 送り先（最後に開いていた図。その場所が一覧に無ければ、いちばん新しく変えた場所の、結線図の入口）
function targetOf(places: Place[]): string | null {
  const last = readLast()
  if (last && places.some((p) => p.id === last.place)) return lastPath(last)
  // updated_at は、サーバが同じ形（ISO 8601、UTC）で返すので、文字の比べで新しさが分かる。同じ時刻（秒まで）なら、後に作った場所
  const newer = (p: Place, a: Place) => p.updated_at > a.updated_at || (p.updated_at === a.updated_at && p.id > a.id)
  const newest = places.reduce<Place | null>((a, p) => (a === null || newer(p, a) ? p : a), null)
  return newest ? diagramPath(newest.id) : null
}

type Props = {
  // 送り先で開くモーダル（/account は settings、/places は places）
  modal?: 'settings' | 'places'
}

// /、/places、/account：最後に開いていた図へ送る（設計書 5.14）。履歴は置き換える（「戻る」で、ここへ戻って送られる輪を作らない）。
// 場所の一覧は、前に読んだものが残っていても、読み直してから決める（別のタブで消された場所へ送らない）。
// いまの URL の ?m= は、送り先にも付ける（modal を指定した道では、そちらを付ける）
export default function Landing({ modal }: Props) {
  const list = useQuery({ queryKey: placeKeys.list(), queryFn: listPlaces })
  const { search } = useLocation()
  const { open } = useModal()

  if (list.isError && !list.isFetching) {
    if (codeOf(list.error) === 'UNAUTHENTICATED') return null
    return (
      <div role="alert" className="error">
        <p>{messageFor(codeOf(list.error))}</p>
        <button type="button" onClick={() => void list.refetch()}>
          やり直す
        </button>
      </div>
    )
  }
  if (!list.data || !list.isFetchedAfterMount || list.isFetching) return <p>読み込み中…</p>

  const target = targetOf(list.data)
  if (target === null) {
    // 場所が 1 つも無い（サーバが最初の場所を作るのに失敗した、まれな場合）。/account、/places は、/ の上でモーダルを開く
    if (modal) return <Navigate to={`/?m=${formatModal({ kind: modal })}`} replace />
    return (
      <section className="empty">
        <p>場所がありません</p>
        <button type="button" className="primary" onClick={() => open({ kind: 'places' })}>
          場所を作る
        </button>
      </section>
    )
  }
  const to = carryModal(target, modal ? `?m=${formatModal({ kind: modal })}` : search)
  return <Navigate to={to} replace state={{ [FROM_LANDING]: true }} />
}
