import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { codeOf } from '../app/queryClient'
import { placeKeys } from './keys'
import type { Graph } from './types'

type Options<V> = {
  // 送る（V に、送り先を決める値も入れる。送る時点の props で送り先が替わらないように）
  send: (value: V) => Promise<void>
  // graph に、送る値を書き込む（送る前に先に書き換え、失敗したら、前の値を書き戻す）
  apply: (graph: Graph, value: V) => Graph
  // 送る前の graph から、書き戻すための値を作る
  previous: (graph: Graph | undefined, value: V) => V
  // ログインの切れ以外の失敗のとき
  onFailed?: () => void
  // 渡すと、同じ値の保存を、1 つずつ順に送る（前の保存の応答を待ってから、次を送る。TanStack Query の scope）。
  // 先に書き換える（apply）のは、送る前のまま、すぐ。配置図は、家具を回す保存が、その前の位置の保存と入れ違わないように使う
  scope?: string
}

// 図の位置の保存（結線図の useLayoutSave と、配置図の usePlanSave）と、graph の取り直しの時期を決める。
// 送る前に、graph の位置を先に書き換えておく（保存を待つ間に、箱が元の位置へ戻らないように）。
// 失敗したら、位置を元に戻し、graph を取り直す（図が、保存されていない位置のまま残らない）。
// 送り直さない（queryClient の既定）。位置の保存に版番号は無く、後から保存したほうが残る。
// refresh（図の操作の後の取り直し）：位置の保存の途中なら、保存が終わるまで待つ
// （保存の前の位置で、図が古い内容に戻らないように）。位置の保存が、取り直しの途中に始まったときも、
// その取り直しを止め（古い位置の応答を使わない）、保存の後に取り直す。返す Promise は、取り直しが終わったときに解決する
export function useGraphSave<V>(placeId: number, options: Options<V>) {
  const client = useQueryClient()
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  })
  const key = placeKeys.graph(placeId)
  // 送っている位置の保存の数と、その後で取り直すか
  const saving = useRef(0)
  const refreshLater = useRef(false)
  // 保存の後の取り直しを待っている refresh
  const waiting = useRef<(() => void)[]>([])

  const refresh = useCallback((): Promise<void> => {
    if (saving.current === 0) return client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
    refreshLater.current = true
    return new Promise<void>((resolve) => waiting.current.push(resolve))
  }, [client, placeId])

  const save = useMutation({
    scope: options.scope === undefined ? undefined : { id: options.scope },
    mutationFn: (value: V) => optionsRef.current.send(value),
    onMutate: async (value) => {
      saving.current += 1
      if (client.isFetching({ queryKey: key }) > 0) refreshLater.current = true
      // 取り直しの途中なら止める（古い位置の応答で、動かした箱が戻らないように）
      await client.cancelQueries({ queryKey: key })
      const previous = optionsRef.current.previous(client.getQueryData<Graph>(key), value)
      client.setQueryData<Graph>(key, (g) => (g ? optionsRef.current.apply(g, value) : g))
      return { previous }
    },
    onError: (error, _value, context) => {
      if (context) client.setQueryData<Graph>(key, (g) => (g ? optionsRef.current.apply(g, context.previous) : g))
      refreshLater.current = true
      if (codeOf(error) !== 'UNAUTHENTICATED') optionsRef.current.onFailed?.()
    },
    onSettled: () => {
      saving.current -= 1
      if (saving.current === 0 && refreshLater.current) {
        refreshLater.current = false
        const done = waiting.current.splice(0)
        void client.invalidateQueries({ queryKey: key }).then(() => done.forEach((resolve) => resolve()))
      }
    },
  })

  const failed = save.isError && codeOf(save.error) !== 'UNAUTHENTICATED'
  // variables は、最後に送った値（失敗したときに、どこへ送ったものかを見分ける）。
  // dismiss は、失敗の印を消す（送っている途中の保存は、そのまま続く）
  return { mutate: save.mutate, mutateAsync: save.mutateAsync, failed, variables: save.variables, refresh, dismiss: save.reset }
}
