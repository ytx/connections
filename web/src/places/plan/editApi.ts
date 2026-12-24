import { z } from 'zod/mini'
import { apiFetch } from '../../api/client'
import { parse } from '../../definitions/api'
import { Furniture, Item, type FurnitureUpdate, type NewFurniture, type PlacementInput } from '../types'

// 配置図の編集の API（家具を足す・変える・消す、実物を置く・外す）。配置図の編集と一緒に、後から読み込む
// （最初に読む分に入れないよう、places/api.ts から分けた）。サーバはキーの組がちょうど合うものだけを受けるので、決まったキーだけを書き出す

const ItemBody = z.object({ item: Item })
const FurnitureBody = z.object({ furniture: Furniture })

export async function createFurniture(roomId: number, input: NewFurniture): Promise<Furniture> {
  const body = { name: input.name, x_cm: input.x_cm, y_cm: input.y_cm, width_cm: input.width_cm, depth_cm: input.depth_cm }
  return parse(FurnitureBody, await apiFetch<unknown>(`/rooms/${roomId}/furniture`, { method: 'POST', body })).furniture
}

export async function updateFurniture(id: number, input: FurnitureUpdate): Promise<Furniture> {
  const body = { name: input.name, width_cm: input.width_cm, depth_cm: input.depth_cm }
  return parse(FurnitureBody, await apiFetch<unknown>(`/furniture/${id}`, { method: 'PUT', body })).furniture
}

export async function deleteFurniture(id: number): Promise<void> {
  await apiFetch<unknown>(`/furniture/${id}`, { method: 'DELETE' })
}

// 実物を部屋に置く・外す。応答は、置いた後の実物
export async function placeItem(itemId: number, input: PlacementInput): Promise<Item> {
  const body =
    input.room_id === null
      ? { room_id: null }
      : { room_id: input.room_id, x_cm: input.x_cm, y_cm: input.y_cm, rotation: input.rotation, height_cm: input.height_cm }
  return parse(ItemBody, await apiFetch<unknown>(`/items/${itemId}/placement`, { method: 'PUT', body })).item
}
