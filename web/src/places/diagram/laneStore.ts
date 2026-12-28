import { createContext, use, useCallback, useLayoutEffect, useSyncExternalStore } from 'react'
import { lanes, type Vertical } from './route'

// 図の線の車線（重なる縦の線分を、左右へずらす量）を決める入れ物。図（Diagram）ごとに 1 つ作り、LaneContext で配る。
// 線（CableEdge）は、ずらす前の通り道の縦の線分を届け出て（report）、自分のずらす量だけを読む（laneOf）。
// 届け出るのは、ずらす前の値なので、ずらした結果が、また届け出を変えることはない（回り続けない）
export type LaneStore = {
  // 線の縦の線分を届け出る（null は、縦の線分が無い・まだ描けない・外れた）。前と同じ値なら何もしない
  report: (key: string, v: Vertical | null) => void
  subscribe: (fn: () => void) => () => void
  // 線のずらす量（届け出ていなければ 0）
  laneOf: (key: string) => number
}

const same = (a: Vertical | undefined, b: Vertical | null) =>
  a === undefined ? b === null : b !== null && a.x === b.x && a.y0 === b.y0 && a.y1 === b.y1 && a.top === b.top

export function createLaneStore(): LaneStore {
  const entries = new Map<string, Vertical>()
  const listeners = new Set<() => void>()
  // 車線は、読むときに求め直す（箱を動かしている間、届け出のたびには求めない）
  let cached: Map<string, number> | null = null
  return {
    report(key, v) {
      if (same(entries.get(key), v)) return
      if (v === null) entries.delete(key)
      else entries.set(key, v)
      cached = null
      for (const fn of [...listeners]) fn()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    laneOf(key) {
      cached ??= lanes([...entries].map(([k, v]) => ({ key: k, x: v.x, y0: v.y0, y1: v.y1, top: v.top })))
      return cached.get(key) ?? 0
    },
  }
}

export const LaneContext = createContext<LaneStore | null>(null)

const noop = () => () => {}
const zero = () => 0

// 線の車線。描いた後に、縦の線分を届け出て、自分のずらす量だけを読む（ほかの線の車線が変わっても、自分のが同じなら描き直さない）。
// 外れるときに、届け出を消す。LaneContext が無ければ 0
export function useLane(key: string, v: Vertical | null): number {
  const store = use(LaneContext)
  const x = v?.x
  const y0 = v?.y0
  const y1 = v?.y1
  const index = v?.index
  const top = v?.top
  // 描いた後、画面に出る前に届け出る（ずらす前の線が、一度見えないように）。値が同じ間は届け直さない
  useLayoutEffect(() => {
    if (!store) return
    store.report(
      key,
      x === undefined || y0 === undefined || y1 === undefined || index === undefined || top === undefined ? null : { index, x, y0, y1, top },
    )
  }, [store, key, index, x, y0, y1, top])
  useLayoutEffect(() => {
    if (!store) return
    return () => store.report(key, null)
  }, [store, key])
  const subscribe = store ? store.subscribe : noop
  const read = useCallback(() => (store ? store.laneOf(key) : 0), [store, key])
  return useSyncExternalStore(subscribe, read, store ? read : zero)
}
