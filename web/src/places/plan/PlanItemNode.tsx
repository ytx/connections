import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { PlacedItem } from './planModel'

export type PlanItemNodeType = Node<{ placed: PlacedItem }, 'planItem'>

// 線の端の印の id（箱の中心に 1 つ。線は、両端の箱の中心を結ぶ。PlanEdge が中心を計算する）
export const CENTER_HANDLE = 'c'

// 置いた実物。定義の大きさどおりの長方形か、大きさの分からないときは 20 cm の丸。
// 小さな箱には名前が入らないので、名前は箱の下に、はみ出して出す。
// 端（Handle）は、線を描くためだけのもの（つなげない、見えない）
function PlanItemNode({ data }: NodeProps<PlanItemNodeType>) {
  const { placed } = data
  return (
    <>
      <div className={placed.footprint.shape === 'mark' ? 'plan-item plan-item-mark' : 'plan-item'} />
      <Handle type="source" id={CENTER_HANDLE} position={Position.Top} isConnectable={false} className="plan-handle" />
      <span className="plan-item-name">{placed.title}</span>
    </>
  )
}

export default memo(PlanItemNode)
