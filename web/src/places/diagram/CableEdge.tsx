import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Position,
  useNodesStore,
  useShallow,
  type Edge,
  type EdgeProps,
  type NodesStore,
} from '@xyflow/react'
import { memo } from 'react'
import { warningTexts } from './labels'
import type { Line } from './model'
import { sameSideRoute, type Rect } from './route'

export type LineEdgeData = { line: Line }
export type LineEdgeType = Edge<LineEdgeData, 'line'>

// 箱の位置と大きさ（測る前は null）。[x, y, 幅, 高さ] の数の並びで返し、useShallow で比べる
// （数が変わったときだけ描き直す。どれかの箱が動くたびに、すべての線を描き直さないように）
function rectOf(store: NodesStore, id: string): number[] {
  const n = store.nodeLookup.get(id)
  const w = n?.measured.width
  const h = n?.measured.height
  if (!n || w === undefined || h === undefined) return []
  return [n.internals.positionAbsolute.x, n.internals.positionAbsolute.y, w, h]
}
const toRect = (v: number[]): Rect | null => (v.length === 4 ? { x: v[0], y: v[1], width: v[2], height: v[3] } : null)

// 図の線（直接の結線と、2 ポートのケーブルの線）。ケーブルの線には、ラベル（題名と長さ）。
// 警告のある線は、色に加えて、線の形（破線。CSS の .line-edge-warning）と、「⚠」と文で示す。
// 両端が同じ側の端子（右と右、左と左）の線は、箱の外側を回る通り道で描き（route.ts）、ラベルは通り道の外側に置く
function CableEdge(props: EdgeProps<LineEdgeType>) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props
  const sameSide = sourcePosition === targetPosition
  const rects = useNodesStore(
    useShallow((s: NodesStore) => (sameSide ? [...rectOf(s, source), ...rectOf(s, target)] : [])),
  )
  const a = toRect(rects.slice(0, 4))
  const b = toRect(rects.slice(4, 8))

  let path: string
  let labelX: number
  let labelY: number
  let labelTransform = 'translate(-50%, -50%)'
  if (sameSide && a && b) {
    const side = sourcePosition === Position.Left ? 'left' : 'right'
    const route = sameSideRoute({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, side, a, b)
    path = route.path
    labelX = route.labelX + (side === 'right' ? 6 : -6)
    labelY = route.labelY
    labelTransform = side === 'right' ? 'translate(0, -50%)' : 'translate(-100%, -50%)'
  } else {
    ;[path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  }

  const line = data?.line
  const warnings = line ? warningTexts(line) : []
  const label = line?.label ?? ''
  return (
    <>
      <BaseEdge id={id} path={path} />
      {(label !== '' || warnings.length > 0) && (
        <EdgeLabelRenderer>
          <div
            className={warnings.length > 0 ? 'line-label line-label-warning nodrag nopan' : 'line-label nodrag nopan'}
            style={{ transform: `${labelTransform} translate(${labelX}px, ${labelY}px)` }}
          >
            {label !== '' && <span>{label}</span>}
            {warnings.map((text) => (
              <span key={text} className="line-warning">
                <span aria-hidden="true">⚠ </span>
                {text}
              </span>
            ))}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export default memo(CableEdge)
