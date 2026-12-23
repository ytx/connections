import type { Edge, Node, ReactFlowInstance } from '@xyflow/react'
import { useCallback, useImperativeHandle, useRef, type RefObject } from 'react'
import type { DiagramView } from './Diagram'

// 置いたばかりで、まだ測っていない箱の大きさの見込み
const UNMEASURED = { width: 200, height: 110 }

// いまの見え方（見えている範囲の中央、箱の位置と大きさ）を、図の外へ渡す（実物を置く位置を決めるため）
export function useDiagramView<N extends Node, E extends Edge>(viewRef: RefObject<DiagramView | null>) {
  const wrapper = useRef<HTMLDivElement>(null)
  const instance = useRef<ReactFlowInstance<N, E> | null>(null)
  const onInit = useCallback((i: ReactFlowInstance<N, E>) => {
    instance.current = i
  }, [])
  useImperativeHandle(
    viewRef,
    () => ({
      center: () => {
        const r = wrapper.current?.getBoundingClientRect()
        if (!r || !instance.current) return { x: 0, y: 0 }
        return instance.current.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
      },
      rects: () =>
        (instance.current?.getNodes() ?? []).map((n) => ({
          x: n.position.x,
          y: n.position.y,
          width: n.measured?.width ?? UNMEASURED.width,
          height: n.measured?.height ?? UNMEASURED.height,
        })),
    }),
    [],
  )
  return { wrapper, onInit }
}
