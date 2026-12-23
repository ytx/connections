import type { Edge, Node, ReactFlowInstance } from '@xyflow/react'
import { useCallback, useEffect, useImperativeHandle, useRef, type RefObject } from 'react'
import type { DiagramView } from './Diagram'

// 置いたばかりで、まだ測っていない箱の大きさの見込み
const UNMEASURED = { width: 200, height: 110 }

// 全体を収めるときの、図の枠との余白（画面の px）
export const FIT_PADDING = '24px'

type Bounds = { x: number; y: number; width: number; height: number }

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
export function useDiagramView<N extends Node, E extends Edge>(viewRef: RefObject<DiagramView | null>, measured: boolean) {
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
    if (bounds) void i.fitBounds(bounds, { padding: FIT_PADDING })
  }, [rects])

  // 最初に、箱を測り終えたら一度だけ収め直す（線とラベルは、箱を測った後に描かれるので、次の描画を待つ）
  const fitted = useRef(false)
  useEffect(() => {
    if (!measured || fitted.current) return
    fitted.current = true
    const frame = requestAnimationFrame(fit)
    return () => cancelAnimationFrame(frame)
  }, [measured, fit])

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
  return { wrapper, onInit, fit }
}
