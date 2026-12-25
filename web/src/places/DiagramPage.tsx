import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { codeOf } from '../app/queryClient'
import { idFromParam } from '../definitions/api'
import { getGraph, placeKeys } from './api'
import Editor from './diagram/Editor'
import { toDiagram } from './diagram/model'
import { GraphLoadFailed, PlaceNotFound } from './PlaceStatus'
import PlaceTabs from './PlaceTabs'
import { useLayoutSave } from './useLayoutSave'

// 場所の結線図（/places/:id）。箱を動かすと、その位置を保存する。置く、つなぐ、外す、消すは Editor。
// 読み込み中、見つからない、読めない、のときは、図の画面の骨組みを使わない（アプリ全体の見出しが出たまま）。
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
    return <GraphLoadFailed code={codeOf(graph.error)} onRetry={() => void graph.refetch()} retrying={graph.isFetching} />
  }
  if (!graph.data || diagram === null) return <p>読み込み中…</p>

  if (diagram === 'broken') {
    return (
      <article className="diagram-page">
        <div className="page-head">
          <h1>{graph.data.place.name}</h1>
          <Link to="/places">場所の一覧へ</Link>
        </div>
        <PlaceTabs placeId={id} current="diagram" />
        <div role="alert" className="error">
          <p>場所の内容を読めませんでした。読み込み直してください</p>
          <button type="button" onClick={() => graph.refetch()} disabled={graph.isFetching}>
            やり直す
          </button>
        </div>
      </article>
    )
  }

  // 図は画面いっぱい。一覧と操作は、左のパネルのタブ（Editor が、図の画面の骨組みに載せる）
  return (
    <Editor
      graph={graph.data}
      boxes={diagram.boxes}
      lines={diagram.lines}
      onMove={layout.onMove}
      refresh={layout.refresh}
      notice={
        layout.failed && (
          <p role="alert" className="error">
            位置を保存できませんでした
          </p>
        )
      }
    />
  )
}
