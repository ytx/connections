import { getViewportForBounds, type Edge, type Node, type ReactFlowInstance } from '@xyflow/react'
import { nodeId } from './model'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react'
import type { DiagramView } from './Diagram'
import { insideRect, visibleRect, type Rect } from './placement'

// 置いたばかりで、まだ測っていない箱の大きさの見込み
const UNMEASURED = { width: 200, height: 110 }

// 全体を収めるときの、図の枠との余白（画面の px）
export const FIT_PADDING = '24px'
// 全体を収めるときの拡大の上限（等倍）。箱が 1 つだけでも、等倍より大きくしない
// （大きくすると、次に置く箱が、重ならない位置へずれた先で、図の枠の外に出る）。
// 利用者が「拡大」で大きくするのは、React Flow の maxZoom（既定 2）まで、これまでどおり
export const FIT_MAX_ZOOM = 1
// 縮める下限（React Flow の minZoom にも使う）
export const MIN_ZOOM = 0.2

type Bounds = { x: number; y: number; width: number; height: number }

// 見せたい箱（実物の id。先頭を優先）。頼むたびに新しいもの（seq で見分ける）
export type ShowRequest = { ids: number[]; seq: number }

function union(rects: Bounds[]): Bounds | null {
  if (rects.length === 0) return null
  const x0 = Math.min(...rects.map((r) => r.x))
  const y0 = Math.min(...rects.map((r) => r.y))
  const x1 = Math.max(...rects.map((r) => r.x + r.width))
  const y1 = Math.max(...rects.map((r) => r.y + r.height))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

// いまの見え方（見えている範囲の中央、箱の位置と大きさ）を、図の外へ渡す（実物を置く位置を決めるため）。
// あわせて、全体を収める（fit）。React Flow の fitView は箱だけを見るので、両端が同じ側の線が箱の外側を回る
// 通り道と、その外側のラベルが、図の外へはみ出す。そこで、描いた線とラベルの範囲も含めて収める
export function useDiagramView<N extends Node, E extends Edge>(
  viewRef: RefObject<DiagramView | null>,
  measured: boolean,
  showRequest: ShowRequest | null = null,
) {
  const wrapper = useRef<HTMLDivElement>(null)
  const instance = useRef<ReactFlowInstance<N, E> | null>(null)
  const onInit = useCallback((i: ReactFlowInstance<N, E>) => {
    instance.current = i
  }, [])

  const rects = useCallback(
    () =>
      (instance.current?.getNodes() ?? []).map((n) => ({
        x: n.position.x,
        y: n.position.y,
        width: n.measured?.width ?? UNMEASURED.width,
        height: n.measured?.height ?? UNMEASURED.height,
      })),
    [],
  )

  const fit = useCallback(() => {
    const i = instance.current
    const root = wrapper.current
    if (!i || !root) return
    // 線の path は、図の座標で描かれている
    const paths = [...root.querySelectorAll<SVGGraphicsElement>('.react-flow__edge-path')].map((p) => p.getBBox())
    // ラベルは画面の上の位置を測り、図の座標に直す
    const labels = [...root.querySelectorAll('.line-label')].map((l) => {
      const r = l.getBoundingClientRect()
      const p = i.screenToFlowPosition({ x: r.left, y: r.top }, { snapToGrid: false })
      const q = i.screenToFlowPosition({ x: r.right, y: r.bottom }, { snapToGrid: false })
      return { x: p.x, y: p.y, width: q.x - p.x, height: q.y - p.y }
    })
    const bounds = union([...rects(), ...paths, ...labels])
    if (!bounds) return
    // fitBounds には拡大の上限の指定が無い（FitBoundsOptions は padding と動きだけ）。
    // そこで、同じ計算（getViewportForBounds）に上限を渡して、setViewport で移す
    const viewport = getViewportForBounds(bounds, root.clientWidth, root.clientHeight, MIN_ZOOM, FIT_MAX_ZOOM, FIT_PADDING)
    void i.setViewport(viewport)
  }, [rects])

  // 箱の全体が、いま見えている範囲に収まっていなければ、全体を収め直す（収まっていれば、図を動かさない）
  const reveal = useCallback(
    (box: Rect) => {
      const i = instance.current
      const root = wrapper.current
      if (!i || !root) return
      if (!insideRect(visibleRect(i.getViewport(), root.clientWidth, root.clientHeight), box)) fit()
    },
    [fit],
  )

  // 最初に、箱を測り終えたら一度だけ収め直す（線とラベルは、箱を測った後に描かれるので、次の描画を待つ）。
  // 収めたら fitted を true にする（図の枠の data-fitted。e2e が、収める前の位置を測らないように待つ印）。
  // 一度だけの印は、収めた後に立てる（effect の中で立てると、開発時の StrictMode の、試しの外しで待ちが取り消された後に、
  // 2 回目の effect が何もしない）
  const [fitted, setFitted] = useState(false)
  useEffect(() => {
    if (!measured || fitted) return
    const frame = requestAnimationFrame(() => {
      fit()
      setFitted(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [measured, fitted, fit])

  // 見せたい箱が、いまの枠に全部は見えていなければ、倍率を変えずに、その中央を枠の中央へ動かす。
  // 今の倍率で全部が入りきらないときは、先頭の箱（線を引き始めた側）を見せる。見えていれば、動かさない
  const show = useCallback((ids: number[]) => {
    const i = instance.current
    const root = wrapper.current
    if (!i || !root || root.clientWidth === 0 || root.clientHeight === 0) return
    const rects = ids.flatMap((id) => {
      const n = i.getNode(nodeId(id))
      const width = n?.measured?.width
      const height = n?.measured?.height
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
  }, [])

  // 頼まれたら、次の描画で見せる。あわせて、その後に枠の大きさが変わったとき（狭い画面で、パネルが開いて枠が縮んだ）に、
  // もう 1 回だけ見せる。利用者が自分で図を動かしたら、取りやめる（引き戻さない）
  // （showRequest は、頼むたびに新しいものを渡す。同じものなら、頼み直さない）
  const pending = useRef<number[] | null>(null)
  useEffect(() => {
    if (!showRequest) return
    const { ids } = showRequest
    pending.current = ids
    const frame = requestAnimationFrame(() => show(ids))
    return () => cancelAnimationFrame(frame)
  }, [showRequest, show])
  useEffect(() => {
    const root = wrapper.current
    if (!root || typeof ResizeObserver !== 'function') return
    let size = `${root.clientWidth}x${root.clientHeight}`
    const observer = new ResizeObserver(() => {
      const now = `${root.clientWidth}x${root.clientHeight}`
      if (now === size) return
      size = now
      const ids = pending.current
      pending.current = null
      if (ids) requestAnimationFrame(() => show(ids))
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [show])
  // 利用者が動かし始めた（event がある）。プログラムで動かしたとき（setCenter、収め直し）は event が無い
  const onMoveStart = useCallback((event: unknown) => {
    if (event) pending.current = null
  }, [])

  useImperativeHandle(
    viewRef,
    () => ({
      center: () => {
        const r = wrapper.current?.getBoundingClientRect()
        if (!r || !instance.current) return { x: 0, y: 0 }
        return instance.current.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
      },
      rects,
    }),
    [rects],
  )
  return { wrapper, onInit, fit, reveal, fitted, onMoveStart }
}

// 置いたばかりの実物（itemId）の箱を、React Flow が測り終えてから見せる（取り直しで箱が現れた後）。見せたら onRevealed
export function useRevealPlaced(reveal: (box: Rect) => void, nodes: Node[], itemId: number | null, onRevealed: () => void) {
  useEffect(() => {
    if (itemId === null) return
    const node = nodes.find((n) => n.id === nodeId(itemId))
    const width = node?.measured?.width
    const height = node?.measured?.height
    if (!node || !width || !height) return
    reveal({ ...node.position, width, height })
    onRevealed()
  }, [reveal, nodes, itemId, onRevealed])
}
