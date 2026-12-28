import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/react'
import { memo, useContext, useEffect, useRef, type MouseEvent } from 'react'
import { kindLabel } from '../../definitions/format'
import { shapeLabel } from '../../definitions/portShapes'
import { handleId, type Box, type Stub } from './model'
import { StubMark } from './OnOtherDiagram'
import { GrabContext, grabKey } from './grabContext'
import { useReadOnly } from '../readOnly'

// 端子を押した（タップした）ときは、箱を選ばない。React Flow は、箱の中のどこを押しても箱を選ぶ（押した知らせが、
// 端子から箱へ伝わる）ので、端子を包む要素で止める。端子そのものの「押してつなぐ」動きは、端子の中で先に済んでいる
const stopAtHandle = (e: MouseEvent) => e.stopPropagation()

// 箱と、その端子に出す相手の印（相手がこの図に無い線）
export type ItemNodeData = { box: Box; stubs: Stub[] }
export type ItemNodeType = Node<ItemNodeData, 'item'>

// 実物の箱。題名と、ポートの一覧（表示名と形）。ポートごとに端子を 1 つ置く。
// 線の相手がこの図に無い端子には、その横に、相手の印（短い線と名前。押すと選ぶ）。
// 種類で絞っているとき、仲間の端子を持たない箱と、仲間でない端子は薄く描く（data-dim。押せる・動かせる・つなげるのは同じ）。
// 入力と指定なしの端子は左、出力の端子は右。端子は、どれも source にして、図は ConnectionMode.Loose で使う
// （ポートは、結線のどちらの端にもなるため）。端子は、引いてつなぐ（マウス）か、順にタップしてつなぐ（タッチ）
function ItemNode({ id, data }: NodeProps<ItemNodeType>) {
  const { box, stubs } = data
  // 選んでいる線の端の端子（その上では、線の端を掴む所を押せるようにする）
  const grabbed = useContext(GrabContext)
  // 読み取り専用（readOnly.ts）では、どの端子からも引けず、どの端子へもつなげない
  // （React Flow の nodesConnectable は、端子の isConnectable に自動では入らないので、端子に直接渡す）
  const readOnly = useReadOnly()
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
    <div className={`item-node item-node-${box.kind}`} data-dim={box.dim ? 'true' : undefined}>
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
            const stub = stubs.find((st) => st.portId === p.portId)
            return (
              <li key={p.portId} className={out ? 'item-node-port out' : 'item-node-port'} data-dim={p.dim ? 'true' : undefined}>
                {/* 包む span は、箱の並びに加わらない（CSS の display: contents。端子の位置は、li を基準のまま） */}
                {/* 読み取り専用では、端子を押しても箱を選ぶ（つなぐ動きが無いので、止めない） */}
                <span className="item-node-handle" onClick={readOnly ? undefined : stopAtHandle}>
                  <Handle
                    type="source"
                    id={handleId(p.portId)}
                    position={out ? Position.Right : Position.Left}
                    isConnectable={!readOnly}
                    isConnectableStart={free && !readOnly}
                    isConnectableEnd={free && !readOnly}
                    className={
                      free ? 'port-free' : readOnly ? 'port-taken port-readonly' : grabbed.has(grabKey(box.itemId, p.portId)) ? 'port-taken port-grabbed' : 'port-taken'
                    }
                    title={free ? `${p.label}（空き）` : `${p.label}（つながっています）`}
                  />
                </span>
                <span className="item-node-port-label">{p.label}</span>
                {/* 作った名前には形が入っているので、横の形の文字は、利用者が名前を付けた端子にだけ出す */}
                {p.named && <span className="item-node-port-shape">{shapeLabel(p.shape)}</span>}
                {stub && <StubMark stub={stub} side={out ? 'right' : 'left'} />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default memo(ItemNode)
