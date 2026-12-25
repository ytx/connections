import { useId } from 'react'
import type { Room } from '../types'
import RoomList, { CreateRoomForm } from './RoomList'

type Props = {
  placeId: number
  rooms: Room[]
  // いまの部屋（入口や、無い部屋のときは無し）
  room?: Room
  // 変える・消すが 404 のとき（usePlanActions の recheck）
  onGone?: () => void
}

// 配置図の、左のパネルの「管理」のタブ。いまの部屋の名前と大きさを変える、消す、部屋を足す。
// 部屋が無いとき（配置図の入口）と、無い部屋を開いたときは、部屋を作るフォーム
export default function PlanManageTab({ placeId, rooms, room, onGone }: Props) {
  const id = useId()
  if (!room || !onGone) {
    return (
      <section className="panel-section" aria-labelledby={id}>
        <h2 id={id}>部屋を作る</h2>
        <p>部屋を作ると、機器の置き場所と、ケーブルの長さが足りるかを確かめられます</p>
        <CreateRoomForm placeId={placeId} />
      </section>
    )
  }
  return <RoomList placeId={placeId} rooms={rooms} current={room} onGone={onGone} />
}
