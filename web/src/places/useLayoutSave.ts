import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'
import { codeOf } from '../app/queryClient'
import { placeKeys, saveLayout } from './api'
import { layoutPositions, type Move } from './diagram/model'
import type { Graph, Position } from './types'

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

// 箱の位置の保存と、graph の取り直しの時期を決める。
// 位置の保存：送る前に、図の位置を先に書き換えておく（保存を待つ間に、箱が元の位置へ戻らないように）。
// 失敗したら、動かした箱を元の位置に戻し、graph を取り直す（図が、保存されていない位置のまま残らない）。
// 送り直さない（queryClient の既定）。位置の保存に版番号は無く、後から保存したほうが残る。
// refresh（結線図の操作の後の取り直し）：位置の保存の途中なら、保存が終わるまで待つ
// （保存の前の位置で、図が古い内容に戻らないように）。位置の保存が、取り直しの途中に始まったときも、
// その取り直しを止め（古い位置の応答を使わない）、保存の後に取り直す
export function useLayoutSave(id: number) {
  const client = useQueryClient()
  const key = placeKeys.graph(id)
  // 送っている位置の保存の数と、その後で取り直すか
  const saving = useRef(0)
  const refreshLater = useRef(false)

  const refresh = useCallback(() => {
    if (saving.current > 0) refreshLater.current = true
    else void client.invalidateQueries({ queryKey: placeKeys.graph(id) })
  }, [client, id])

  const save = useMutation({
    mutationFn: (positions: Position[]) => saveLayout(id, positions),
    onMutate: async (positions) => {
      saving.current += 1
      if (client.isFetching({ queryKey: key }) > 0) refreshLater.current = true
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
      refreshLater.current = true
    },
    onSettled: () => {
      saving.current -= 1
      if (saving.current === 0 && refreshLater.current) {
        refreshLater.current = false
        void client.invalidateQueries({ queryKey: key })
      }
    },
  })

  const onMove = (moves: Move[]) => save.mutate(layoutPositions(moves))
  const failed = save.isError && codeOf(save.error) !== 'UNAUTHENTICATED'
  return { onMove, failed, refresh }
}
