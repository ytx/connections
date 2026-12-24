import type { Node, NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { Furniture } from '../types'

export type FurnitureNodeType = Node<{ furniture: Furniture }, 'furniture'>

// 家具。大きさは node の width と height（px）。名前は家具の中
function FurnitureNode({ data }: NodeProps<FurnitureNodeType>) {
  return (
    <div className="plan-furniture">
      <span className="plan-furniture-name">{data.furniture.name}</span>
    </div>
  )
}

export default memo(FurnitureNode)
