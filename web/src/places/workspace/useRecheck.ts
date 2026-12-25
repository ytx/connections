import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { placeKeys } from '../keys'
import type { Graph } from '../types'

// 取り直して、開いているもの（部屋、結線図）が無くなっていたら、理由の文を持って入口（entry）へ移る
// （別の画面で消されていたとき）。理由の文は、移った先のページが useNotice で出す（この部品は、移ると消えるため。履歴の state で渡す）。
// 図の操作は、どれもこの 1 つの道を通る（位置の保存、図の中の操作、名前を変える・消す）。
// refresh は、位置の保存の途中なら、その後に取り直す（useGraphSave）
export function useRecheck(placeId: number, refresh: () => Promise<void>, exists: (graph: Graph) => boolean, entry: string, text: string) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const existsRef = useRef(exists)
  useEffect(() => {
    existsRef.current = exists
  })
  return useCallback(() => {
    void refresh().then(() => {
      const g = client.getQueryData<Graph>(placeKeys.graph(placeId))
      if (g && !existsRef.current(g)) navigate(entry, { replace: true, state: { notice: text } })
    })
  }, [refresh, client, placeId, entry, text, navigate])
}
