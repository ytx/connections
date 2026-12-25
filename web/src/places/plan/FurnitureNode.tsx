import type { Node, NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { Furniture } from '../types'
import { furnitureNameOutside } from './furnitureName'

export type FurnitureNodeType = Node<{ furniture: Furniture }, 'furniture'>

// 家具。大きさは node の width と height（px）
function FurnitureNode({ data, width }: NodeProps<FurnitureNodeType>) {
  const { name } = data.furniture
  const outside = furnitureNameOutside(name, width ?? 0)
  return (
    <div className="plan-furniture">
      <span className={outside ? 'plan-furniture-name plan-furniture-name-outside' : 'plan-furniture-name'}>{name}</span>
    </div>
  )
}

export default memo(FurnitureNode)
