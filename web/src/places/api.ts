import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { apiFetch } from '../api/client'
import { parse } from '../definitions/api'
import { placeKeys } from './keys'
import {
  AddedItem,
  ConnectResult,
  Furniture,
  Graph,
  Item,
  Place,
  Room,
  type ConnectInput,
  type FurnitureUpdate,
  type ItemUpdate,
  type NewFurniture,
  type NewItem,
  type PlacementInput,
  type Position,
  type RoomInput,
  type RoomLayout,
  type SwapWith,
  type Via,
} from './types'

// 問い合わせのキーは keys.ts（定義の API も使うので、別のファイルに置く）。これまでどおり、ここからも使える
export { placeKeys }

const ListBody = z.object({ places: z.array(Place) })
const PlaceBody = z.object({ place: Place })
const ItemBody = z.object({ item: Item })
const RoomBody = z.object({ room: Room })
const FurnitureBody = z.object({ furniture: Furniture })

// ---- 場所

export async function listPlaces(): Promise<Place[]> {
  return parse(ListBody, await apiFetch<unknown>('/places')).places
}

export async function createPlace(name: string): Promise<Place> {
  return parse(PlaceBody, await apiFetch<unknown>('/places', { method: 'POST', body: { name } })).place
}

export async function renamePlace(id: number, name: string): Promise<Place> {
  return parse(PlaceBody, await apiFetch<unknown>(`/places/${id}`, { method: 'PUT', body: { name } })).place
}

// その場所の実物と結線も消える
export async function deletePlace(id: number): Promise<void> {
  await apiFetch<unknown>(`/places/${id}`, { method: 'DELETE' })
}

// 場所の内容（場所の名前、実物、その定義、結線）
export async function getGraph(id: number): Promise<Graph> {
  return parse(Graph, await apiFetch<unknown>(`/places/${id}/graph`))
}

// ---- 実物

export async function addItem(placeId: number, input: NewItem): Promise<AddedItem> {
  const body = {
    definition_id: input.definition_id,
    name: input.name ?? null,
    x: input.x,
    y: input.y,
    cable_length_cm: input.cable_length_cm ?? null,
  }
  return parse(AddedItem, await apiFetch<unknown>(`/places/${placeId}/items`, { method: 'POST', body }))
}

// name と cable_length_cm の両方を送る（サーバは、欠けていると 422）
export async function updateItem(itemId: number, input: ItemUpdate): Promise<Item> {
  const body = { name: input.name, cable_length_cm: input.cable_length_cm }
  return parse(ItemBody, await apiFetch<unknown>(`/items/${itemId}`, { method: 'PUT', body })).item
}

// その実物の結線も消える
export async function deleteItem(itemId: number): Promise<void> {
  await apiFetch<unknown>(`/items/${itemId}`, { method: 'DELETE' })
}

// 動かした実物の位置を、まとめて保存する（1 回に 300 個まで）
export async function saveLayout(placeId: number, positions: Position[]): Promise<void> {
  const items = positions.map(({ id, x, y }) => ({ id, x, y }))
  await apiFetch<unknown>(`/places/${placeId}/layout`, { method: 'PUT', body: { items } })
}

// ---- 結線

// サーバはキーの組がちょうど合うものだけを受けるので、決まったキーだけを書き出す
function viaBody(via: Via) {
  if (via === null) return null
  if (via.item_id !== undefined) return { item_id: via.item_id }
  return { definition_id: via.definition_id, x: via.x, y: via.y }
}

// 結線を作る。ケーブルをはさむと、結線は 2 つ（A → ケーブル、ケーブル → B）
export async function connect(placeId: number, { a, b, via }: ConnectInput): Promise<ConnectResult> {
  const body = { a: { item_id: a.item_id, port_id: a.port_id }, b: { item_id: b.item_id, port_id: b.port_id }, via: viaBody(via) }
  return parse(ConnectResult, await apiFetch<unknown>(`/places/${placeId}/connections`, { method: 'POST', body }))
}

export async function disconnect(connectionId: number): Promise<void> {
  await apiFetch<unknown>(`/connections/${connectionId}`, { method: 'DELETE' })
}

// はさんでいるケーブルを替える。結線の id は変わらない。元のケーブルは、結線 0 で残る
export async function swapCable(itemId: number, withCable: SwapWith): Promise<ConnectResult> {
  const body = withCable.item_id !== undefined ? { item_id: withCable.item_id } : { definition_id: withCable.definition_id }
  return parse(ConnectResult, await apiFetch<unknown>(`/items/${itemId}/swap`, { method: 'POST', body }))
}

// ---- 部屋と家具（配置図）。サーバはキーの組がちょうど合うものだけを受けるので、決まったキーだけを書き出す

export async function createRoom(placeId: number, input: RoomInput): Promise<Room> {
  const body = { name: input.name, width_cm: input.width_cm, depth_cm: input.depth_cm }
  return parse(RoomBody, await apiFetch<unknown>(`/places/${placeId}/rooms`, { method: 'POST', body })).room
}

// 小さくして中のものがはみ出すときは 422（fields.width_cm か depth_cm に「中のものが、はみ出します」）
export async function updateRoom(roomId: number, input: RoomInput): Promise<Room> {
  const body = { name: input.name, width_cm: input.width_cm, depth_cm: input.depth_cm }
  return parse(RoomBody, await apiFetch<unknown>(`/rooms/${roomId}`, { method: 'PUT', body })).room
}

// 家具も消える。置いてあった実物は「置いていない」に戻る（実物と結線は残る）
export async function deleteRoom(roomId: number): Promise<void> {
  await apiFetch<unknown>(`/rooms/${roomId}`, { method: 'DELETE' })
}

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

// 部屋の中の家具と実物の位置を、まとめて保存する（向きと高さは変えない）
export async function saveRoomLayout(roomId: number, layout: RoomLayout): Promise<void> {
  const pick = ({ id, x_cm, y_cm }: { id: number; x_cm: number; y_cm: number }) => ({ id, x_cm, y_cm })
  const body = { furniture: layout.furniture.map(pick), items: layout.items.map(pick) }
  await apiFetch<unknown>(`/rooms/${roomId}/layout`, { method: 'PUT', body })
}

// ---- 問い合わせの後始末

// 場所を作った・名前を変えた後。一覧を古い扱いにする。名前を変えたときは、その場所の graph も（名前を持つため）
export function afterPlaceSaved(client: QueryClient, id?: number): Promise<void> {
  const lists = client.invalidateQueries({ queryKey: placeKeys.list() })
  if (id === undefined) return lists
  return Promise.all([lists, client.invalidateQueries({ queryKey: placeKeys.graph(id) })]).then(() => undefined)
}

// 場所を消した後。その場所の graph は捨て、一覧を古い扱いにする
export function afterPlaceDeleted(client: QueryClient, id: number): Promise<void> {
  client.removeQueries({ queryKey: placeKeys.graph(id), exact: true })
  return client.invalidateQueries({ queryKey: placeKeys.list() })
}

// 部屋を作った・変えた後。graph の部屋を足す・差し替えてから（移った先ですぐ描けるように）、graph を古い扱いにする
export function afterRoomSaved(client: QueryClient, placeId: number, room: Room): Promise<void> {
  client.setQueryData<Graph>(placeKeys.graph(placeId), (g) => {
    if (!g) return g
    const exists = g.rooms.some((r) => r.id === room.id)
    return { ...g, rooms: exists ? g.rooms.map((r) => (r.id === room.id ? room : r)) : [...g.rooms, room] }
  })
  return client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
}

// 部屋を消した後。サーバと同じく、その部屋と家具を除き、置いてあった実物を「置いていない」に戻してから、graph を古い扱いにする
export function afterRoomDeleted(client: QueryClient, placeId: number, roomId: number): Promise<void> {
  client.setQueryData<Graph>(placeKeys.graph(placeId), (g) => {
    if (!g) return g
    return {
      ...g,
      rooms: g.rooms.filter((r) => r.id !== roomId),
      furniture: g.furniture.filter((f) => f.room_id !== roomId),
      items: g.items.map((i) =>
        i.room_id === roomId ? { ...i, room_id: null, plan_x_cm: null, plan_y_cm: null, rotation: 0 as const, height_cm: null } : i,
      ),
    }
  })
  return client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
}
