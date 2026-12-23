import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { idFromParam } from '../definitions/api'
import { getGraph, placeKeys } from './api'

function PlaceNotFound() {
  return (
    <section>
      <h1>見つかりません</h1>
      <p>
        <Link to="/places">場所の一覧へ</Link>
      </p>
    </section>
  )
}

// 場所の結線図（/places/:id）。いまは仮で、場所の名前だけを出す（結線図は次の Task で作る）
export default function PlacePage() {
  const id = idFromParam(useParams().id)
  const graph = useQuery({
    queryKey: placeKeys.graph(id ?? 0),
    queryFn: () => getGraph(id ?? 0),
    enabled: id !== null,
  })

  if (id === null || (graph.isError && codeOf(graph.error) === 'NOT_FOUND')) return <PlaceNotFound />
  if (graph.isError) {
    if (codeOf(graph.error) === 'UNAUTHENTICATED') return null
    return (
      <div role="alert" className="error">
        <p>{messageFor(codeOf(graph.error))}</p>
        <button type="button" onClick={() => graph.refetch()} disabled={graph.isFetching}>
          やり直す
        </button>
      </div>
    )
  }
  if (!graph.data) return <p>読み込み中…</p>

  return (
    <article>
      <h1 className="def-heading">{graph.data.place.name}</h1>
      <p className="small">結線図は、まだありません</p>
      <p>
        <Link to="/places">場所の一覧へ</Link>
      </p>
    </article>
  )
}
