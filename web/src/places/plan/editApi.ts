import { z } from 'zod/mini'
import { apiFetch, parse } from '../../api/client'
import { AddedItem, Furniture, Item, pickBody, type DefinitionPick, type FurnitureUpdate, type NewFurniture, type PlacementInput } from '../types'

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

// 定義から実物を作り、同じ要求の中で、部屋に置く（どの結線図にも載せない。設計書 5.14）。
// 元は、自分の定義か、汎用・公開中の定義（DefinitionPick）。ケーブルの定義は 422（definition_id）。応答は、結線図に載せるときと同じ形（item と definition）
export async function createPlacedItem(
  placeId: number,
  pick: DefinitionPick,
  spot: { room_id: number; x_cm: number; y_cm: number; rotation: Item['rotation']; height_cm: number | null },
): Promise<AddedItem> {
  const body = {
    ...pickBody(pick),
    name: null,
    placement: { room_id: spot.room_id, x_cm: spot.x_cm, y_cm: spot.y_cm, rotation: spot.rotation, height_cm: spot.height_cm },
  }
  return parse(AddedItem, await apiFetch<unknown>(`/places/${placeId}/items`, { method: 'POST', body }))
}
