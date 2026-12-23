import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { idFromParam } from '../definitions/api'
import { getGraph, placeKeys } from './api'
import Editor from './diagram/Editor'
import { toDiagram } from './diagram/model'
import { useLayoutSave } from './useLayoutSave'

function PlaceNotFound() {
  return (
    <section>
      <h1>場所が見つかりません</h1>
      <p>
        <Link to="/places">場所の一覧へ</Link>
      </p>
    </section>
  )
}

// 場所の結線図（/places/:id）。箱を動かすと、その位置を保存する。置く、つなぐ、外す、消すは Editor。
// このページは、図（React Flow）と一緒に、経路の側（routes.tsx）で後から読み込む
export default function DiagramPage() {
  const id = idFromParam(useParams().id)
  const graph = useQuery({ queryKey: placeKeys.graph(id ?? 0), queryFn: () => getGraph(id ?? 0), enabled: id !== null })
  const layout = useLayoutSave(id ?? 0)

  const diagram = useMemo(() => {
    if (!graph.data) return null
    try {
      return toDiagram(graph.data)
    } catch {
      return 'broken' as const
    }
  }, [graph.data])

  if (id === null || (graph.isError && codeOf(graph.error) === 'NOT_FOUND')) return <PlaceNotFound />
  if (graph.isError && !graph.data) {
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
  if (!graph.data || diagram === null) return <p>読み込み中…</p>

  return (
    <article className="diagram-page">
      <div className="page-head">
        <h1>{graph.data.place.name}</h1>
        <Link to="/places">場所の一覧へ</Link>
      </div>
      {layout.failed && (
        <p role="alert" className="error">
          位置を保存できませんでした
        </p>
      )}
      {diagram === 'broken' ? (
        <div role="alert" className="error">
          <p>場所の内容を読めませんでした。読み込み直してください</p>
          <button type="button" onClick={() => graph.refetch()} disabled={graph.isFetching}>
            やり直す
          </button>
        </div>
      ) : (
        <Editor graph={graph.data} boxes={diagram.boxes} lines={diagram.lines} onMove={layout.onMove} refresh={layout.refresh} />
      )}
    </article>
  )
}
