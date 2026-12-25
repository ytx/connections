import type { ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { insideRect, union, visibleRect } from '../diagram/placement'

// 見せたい箱（先頭を優先）。頼むたびに新しいもの（seq で見分ける）。
// useShowNodes に渡すときの ids は、図のライブラリの箱の id（結線図は item-1、配置図は item-1 や furniture-2）
export type ShowRequest<T = string> = { ids: T[]; seq: number }

// 見せたい箱を頼む側（結線図の Editor、配置図の PlanEditor）。show(ids) を呼ぶたびに、新しい頼みになる
export function useShowRequest<T>() {
  const [request, setRequest] = useState<ShowRequest<T> | null>(null)
  const show = useCallback((ids: T[]) => setRequest((prev) => ({ ids, seq: (prev?.seq ?? 0) + 1 })), [])
  return [request, show] as const
}

// 図のライブラリの instance のうち、ここで使うもの
type Viewer = Pick<ReactFlowInstance, 'getNode' | 'getViewport' | 'setCenter'>

const sizeOf = (el: HTMLElement) => `${el.clientWidth}x${el.clientHeight}`

// 選んだ箱を、図の枠（wrapper）の中に見せる（結線図と配置図で共にする。設計書 5.12 の狭い画面の決まり）。
// 箱が、いまの枠に全部は見えていなければ、倍率を変えずに、その中央を枠の中央へ動かす。いまの倍率で全部が入りきらない
// ときは、先頭の箱を見せる。見えていれば、動かさない。
// 頼まれたら、次の描画で見せる。ただし、枠の大きさが、図のライブラリが最後に知った大きさと違うとき（狭い画面で、選ぶと
// 同時にパネルが開いて枠が縮んだ）は、ライブラリがまだ古い大きさで中央を計算するので、大きさの変化が知らされるのを待って
// から 1 回だけ見せる。どちらでも、見せたら頼みは消す（後で枠の大きさが変わっても、もう動かさない）。
// 利用者が自分で図を動かし始めたら（onMoveStart に event がある）、待っている頼みを取りやめる（引き戻さない）
export function useShowNodes(
  wrapper: RefObject<HTMLElement | null>,
  instance: RefObject<Viewer | null>,
  request: ShowRequest | null,
) {
  const show = useCallback(
    (ids: string[]) => {
      const i = instance.current
      const root = wrapper.current
      if (!i || !root || root.clientWidth === 0 || root.clientHeight === 0) return
      const rects = ids.flatMap((id) => {
        const n = i.getNode(id)
        // 測った大きさ。測る前は、node に書いた大きさ（配置図の箱は、大きさを決めて描く）
        const width = n?.measured?.width ?? n?.width
        const height = n?.measured?.height ?? n?.height
        return n && width && height ? [{ ...n.position, width, height }] : []
      })
      const all = union(rects)
      if (!all) return
      const viewport = i.getViewport()
      const view = visibleRect(viewport, root.clientWidth, root.clientHeight)
      if (insideRect(view, all)) return
      const fits = all.width <= view.width && all.height <= view.height
      const target = fits ? all : rects[0]
      if (!fits && insideRect(view, target)) return
      void i.setCenter(target.x + target.width / 2, target.y + target.height / 2, { zoom: viewport.zoom })
    },
    [instance, wrapper],
  )

  // 待っている頼み（枠の大きさの変化を待っている間だけ）と、大きさの変化を見ている仕組みが最後に知った枠の大きさ
  const pending = useRef<string[] | null>(null)
  const observed = useRef<string | null>(null)
  useEffect(() => {
    if (!request) return
    const { ids } = request
    pending.current = ids
    const frame = requestAnimationFrame(() => {
      const root = wrapper.current
      // 大きさの変化が、まだ知らされていない。知らされてから見せる（下の effect）
      if (root && observed.current !== null && observed.current !== sizeOf(root)) return
      pending.current = null
      show(ids)
    })
    return () => cancelAnimationFrame(frame)
  }, [request, show, wrapper])
  useEffect(() => {
    const root = wrapper.current
    if (!root || typeof ResizeObserver !== 'function') return
    observed.current = sizeOf(root)
    const observer = new ResizeObserver(() => {
      const now = sizeOf(root)
      if (now === observed.current) return
      observed.current = now
      const ids = pending.current
      pending.current = null
      // 図のライブラリも、同じ知らせで大きさを持ち直す。それを待ってから見せる
      if (ids) requestAnimationFrame(() => show(ids))
    })
    observer.observe(root)
    return () => {
      observer.disconnect()
      observed.current = null
    }
  }, [show, wrapper])
  // 利用者が動かし始めた（event がある）。プログラムで動かしたとき（setCenter、収め直し）は event が無い
  const onMoveStart = useCallback((event: unknown) => {
    if (event) pending.current = null
  }, [])

  return { onMoveStart }
}
