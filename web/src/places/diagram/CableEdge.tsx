import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react'
import { memo } from 'react'
import { warningTexts } from './labels'
import type { Line } from './model'

export type LineEdgeData = { line: Line }
export type LineEdgeType = Edge<LineEdgeData, 'line'>

// 図の線（直接の結線と、2 ポートのケーブルの線）。ケーブルの線には、ラベル（題名と長さ）。
// 警告のある線は、色に加えて、線の形（破線。CSS の .line-edge-warning）と、「⚠」と文で示す
function CableEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<LineEdgeType>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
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
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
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
