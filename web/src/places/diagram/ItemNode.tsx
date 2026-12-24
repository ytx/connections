import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/react'
import { memo, useEffect, useRef } from 'react'
import { kindLabel } from '../../definitions/format'
import { shapeLabel } from '../../definitions/portShapes'
import { handleId, type Box } from './model'

export type ItemNodeData = { box: Box }
export type ItemNodeType = Node<ItemNodeData, 'item'>

// 実物の箱。題名と、ポートの一覧（表示名と形）。ポートごとに端子を 1 つ置く。
// 入力と指定なしの端子は左、出力の端子は右。端子は、どれも source にして、図は ConnectionMode.Loose で使う
// （ポートは、結線のどちらの端にもなるため）。端子は、引いてつなぐ（マウス）か、順にタップしてつなぐ（タッチ）
function ItemNode({ id, data }: NodeProps<ItemNodeType>) {
  const { box } = data
  // ポートの並びや向きが変わると、端子の位置が変わる。箱の大きさが同じだと React Flow は測り直さないので、知らせる
  // （取り直しで、定義を直した内容が来たとき）。最初に描いたときは、React Flow が自分で測る
  const updateNodeInternals = useUpdateNodeInternals()
  const handlesKey = box.ports.map((p) => `${p.portId}:${p.direction}`).join(',')
  const shownKey = useRef(handlesKey)
  useEffect(() => {
    if (shownKey.current === handlesKey) return
    shownKey.current = handlesKey
    updateNodeInternals(id)
  }, [id, handlesKey, updateNodeInternals])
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
            // つながっているポートからは引けず、そこへもつなげない（1 つのポートに結線は 1 つ）
            const free = p.connectionId === null
            return (
              <li key={p.portId} className={out ? 'item-node-port out' : 'item-node-port'}>
                <Handle
                  type="source"
                  id={handleId(p.portId)}
                  position={out ? Position.Right : Position.Left}
                  isConnectableStart={free}
                  isConnectableEnd={free}
                  className={free ? 'port-free' : 'port-taken'}
                  title={free ? `${p.label}（空き）` : `${p.label}（つながっています）`}
                />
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
