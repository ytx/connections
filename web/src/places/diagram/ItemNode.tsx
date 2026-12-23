import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import { kindLabel } from '../../definitions/format'
import { shapeLabel } from '../../definitions/portShapes'
import { handleId, type Box } from './model'

export type ItemNodeData = { box: Box }
export type ItemNodeType = Node<ItemNodeData, 'item'>

// 実物の箱。題名と、ポートの一覧（表示名と形）。ポートごとに端子を 1 つ置く。
// 入力と指定なしの端子は左、出力の端子は右。端子は、どれも source にして、図は ConnectionMode.Loose で使う
// （ポートは、結線のどちらの端にもなるため）
function ItemNode({ data }: NodeProps<ItemNodeType>) {
  const { box } = data
  return (
    <div className={`item-node item-node-${box.kind}`}>
      <div className="item-node-head">
        <span className="item-node-kind">{kindLabel(box.kind)}</span>
        <span className="item-node-title">{box.title}</span>
      </div>
      {box.ports.length > 0 && (
        <ul className="item-node-ports">
          {box.ports.map((p) => {
            const out = p.direction === 'out'
            return (
              <li key={p.portId} className={out ? 'item-node-port out' : 'item-node-port'}>
                <Handle type="source" id={handleId(p.portId)} position={out ? Position.Right : Position.Left} />
                <span className="item-node-port-label">{p.label}</span>
                <span className="item-node-port-shape">{shapeLabel(p.shape)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default memo(ItemNode)
