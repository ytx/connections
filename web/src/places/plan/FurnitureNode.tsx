import type { Node, NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { Furniture } from '../types'
import { furnitureNameOutside } from './furnitureName'

// dim：種類で絞っている（家具は、どの仲間の線とも関わらないので、絞っている間は薄く描く。選べる・動かせるのは同じ）
export type FurnitureNodeType = Node<{ furniture: Furniture; dim: boolean }, 'furniture'>

// 家具。大きさは node の width と height（px）
function FurnitureNode({ data, width }: NodeProps<FurnitureNodeType>) {
  const { name } = data.furniture
  const dim = data.dim ? 'true' : undefined
  const outside = furnitureNameOutside(name, width ?? 0)
  return (
    <div className="plan-furniture" data-dim={dim}>
      <span className={outside ? 'plan-furniture-name plan-furniture-name-outside' : 'plan-furniture-name'}>{name}</span>
    </div>
  )
}

export default memo(FurnitureNode)
