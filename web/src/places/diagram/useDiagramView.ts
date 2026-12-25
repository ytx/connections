import { getViewportForBounds, type Edge, type Node, type ReactFlowInstance } from '@xyflow/react'
import { nodeId } from './model'
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react'
import { useShowNodes, type ShowRequest as SharedShowRequest } from '../workspace/useShowNodes'
import type { DiagramView } from './Diagram'
import { insideRect, union, visibleRect, type Rect } from './placement'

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

// 見せたい箱（実物の id。先頭を優先）。頼むたびに新しいもの（seq で見分ける）
export type ShowRequest = SharedShowRequest<number>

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
    // ラベルと、相手の印（箱の外へ出る）は、画面の上の位置を測り、図の座標に直す
    const labels = [...root.querySelectorAll('.line-label, .item-stub')].map((l) => {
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

  // 見せたい箱（実物の id）を、図の箱の id にして、共通の「見せる」に渡す（workspace/useShowNodes）
  const nodeRequest = useMemo(
    () => (showRequest ? { ids: showRequest.ids.map(nodeId), seq: showRequest.seq } : null),
    [showRequest],
  )
  const { onMoveStart } = useShowNodes(wrapper, instance, nodeRequest)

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
