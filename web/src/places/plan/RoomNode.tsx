import type { Node, NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { Room } from '../types'

export type RoomNodeType = Node<{ room: Room }, 'room'>

// 部屋の枠（動かせない、選べない、Tab で止まらない）。大きさは node の width と height（px）
function RoomNode(_props: NodeProps<RoomNodeType>) {
  return <div className="plan-room" aria-hidden="true" />
}

export default memo(RoomNode)
