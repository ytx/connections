import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { idFromParam } from '../definitions/api'
import { kindLabel } from '../definitions/format'
import { getGraph, placeKeys, saveLayout } from './api'
import { itemTitle, lineText } from './diagram/labels'
import { layoutPositions, toDiagram, type Box, type Line, type Move } from './diagram/model'
import type { Graph, Position } from './types'

// 図（React Flow を含む）は、このページを開いたときに読み込む（最初に読み込む JavaScript を小さくする）
const Diagram = lazy(() => import('./diagram/Diagram'))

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

// graph の実物の位置を書き換える（ほかは、そのまま）
function withPositions(graph: Graph, positions: Position[]): Graph {
  const byId = new Map(positions.map((p) => [p.id, p]))
  return {
    ...graph,
    items: graph.items.map((item) => {
      const p = byId.get(item.id)
      return p ? { ...item, x: p.x, y: p.y } : item
    }),
  }
}

// 図と同じ内容を、文で読める形にしたもの（キーボードや読み上げのため）。折りたたんでおく
function DiagramList({ graph, boxes, lines }: { graph: Graph; boxes: Box[]; lines: Line[] }) {
  const definitions = new Map(graph.definitions.map((d) => [d.id, d]))
  return (
    <details className="diagram-list">
      <summary>一覧で見る</summary>
      <section aria-labelledby="diagram-list-items">
        <h2 id="diagram-list-items">実物</h2>
        <ul>
          {graph.items.map((item) => {
            const d = definitions.get(item.definition_id)
            return d ? <li key={item.id}>{`${itemTitle(item, d)}（${kindLabel(d.kind)}）`}</li> : null
          })}
        </ul>
      </section>
      <section aria-labelledby="diagram-list-lines">
        <h2 id="diagram-list-lines">結線</h2>
        {lines.length === 0 ? (
          <p className="small">結線はありません</p>
        ) : (
          <ul>
            {lines.map((line) => (
              <li key={line.key}>{lineText(line, boxes)}</li>
            ))}
          </ul>
        )}
      </section>
    </details>
  )
}

// 場所の結線図（/places/:id）。箱を動かすと、その位置を保存する
export default function DiagramPage() {
  const id = idFromParam(useParams().id)
  const client = useQueryClient()
  const key = placeKeys.graph(id ?? 0)
  const graph = useQuery({ queryKey: key, queryFn: () => getGraph(id ?? 0), enabled: id !== null })

  const diagram = useMemo(() => {
    if (!graph.data) return null
    try {
      return toDiagram(graph.data)
    } catch {
      return 'broken' as const
    }
  }, [graph.data])

  // 位置の保存。送る前に、図の位置を先に書き換えておく（保存を待つ間に、箱が元の位置へ戻らないように）。
  // 失敗したら、動かした箱を元の位置に戻し、graph を取り直す（図が、保存されていない位置のまま残らない）。
  // 送り直さない（queryClient の既定）。位置の保存に版番号は無く、後から保存したほうが残る
  const save = useMutation({
    mutationFn: (positions: Position[]) => saveLayout(id ?? 0, positions),
    onMutate: async (positions) => {
      // 取り直しの途中なら止める（古い位置の応答で、動かした箱が戻らないように）
      await client.cancelQueries({ queryKey: key })
      const before = client.getQueryData<Graph>(key)
      const previous = (before?.items ?? [])
        .filter((item) => positions.some((p) => p.id === item.id))
        .map(({ id: itemId, x, y }) => ({ id: itemId, x, y }))
      client.setQueryData<Graph>(key, (g) => (g ? withPositions(g, positions) : g))
      return { previous }
    },
    onError: (_error, _positions, context) => {
      if (context) client.setQueryData<Graph>(key, (g) => (g ? withPositions(g, context.previous) : g))
      void client.invalidateQueries({ queryKey: key })
    },
  })
  const onMove = (moves: Move[]) => save.mutate(layoutPositions(moves))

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

  const saveFailed = save.isError && codeOf(save.error) !== 'UNAUTHENTICATED'
  return (
    <article className="diagram-page">
      <div className="page-head">
        <h1>{graph.data.place.name}</h1>
        <Link to="/places">場所の一覧へ</Link>
      </div>
      {saveFailed && (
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
      ) : graph.data.items.length === 0 ? (
        <p className="empty">実物を置いてください</p>
      ) : (
        <>
          <Suspense fallback={<p className="diagram-loading">図を読み込み中…</p>}>
            <Diagram boxes={diagram.boxes} lines={diagram.lines} onMove={onMove} />
          </Suspense>
          <DiagramList graph={graph.data} boxes={diagram.boxes} lines={diagram.lines} />
        </>
      )}
    </article>
  )
}
