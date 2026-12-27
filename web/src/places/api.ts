import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { apiFetch, parse } from '../api/client'
import { placeKeys } from './keys'
import {
  AddedItem,
  BypassResult,
  ConnectResult,
  Graph,
  Item,
  Room,
  type ConnectInput,
  type End,
  type ItemUpdate,
  type NewItem,
  type RoomInput,
  type RoomLayout,
  type SwapWith,
  type Via,
  type ViaItem,
  type ViaNew,
} from './types'

// 問い合わせのキーは keys.ts（定義の API も使うので、別のファイルに置く）。これまでどおり、ここからも使える
export { placeKeys }
export { afterPlaceDeleted, afterPlaceSaved, createPlace, deletePlace, listPlaces, renamePlace } from './placesApi'

const ItemBody = z.object({ item: Item })
const RoomBody = z.object({ room: Room })

// 場所の内容（場所の名前、実物、その定義、結線）
export async function getGraph(id: number): Promise<Graph> {
  return parse(Graph, await apiFetch<unknown>(`/places/${id}/graph`))
}

// ---- 実物

// 作った実物を、開いている結線図（diagramId）に、同じ位置で載せる
export async function addItem(placeId: number, input: NewItem, diagramId: number): Promise<AddedItem> {
  const body = {
    diagram_id: diagramId,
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

// ---- 結線

// サーバはキーの組がちょうど合うものだけを受けるので、決まったキーだけを書き出す
function viaBody(via: Via) {
  if (via === null) return null
  if (via.item_id !== undefined) return { item_id: via.item_id }
  if (via.auto) return { auto: true, x: via.x, y: via.y }
  return { definition_id: via.definition_id, x: via.x, y: via.y }
}

// 結線を作る。ケーブルをはさむと、結線は 2 つ（A → ケーブル、ケーブル → B）。
// ケーブルの定義から新しく作るとき（自動でケーブルが入ったときも）は、作ったケーブルを、開いている結線図（diagramId）に載せる
export async function connect(placeId: number, { a, b, via }: ConnectInput, diagramId: number): Promise<ConnectResult> {
  const body = { diagram_id: diagramId, a: { item_id: a.item_id, port_id: a.port_id }, b: { item_id: b.item_id, port_id: b.port_id }, via: viaBody(via) }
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

// ケーブルの線を、直接つなぐに変える（ケーブルの 2 つの結線を消し、両隣を直接つなぐ）。
// 汎用のケーブルの写しで、名前も長さも入れていないケーブルは、一緒に消える（removed_item_id）。ほかは、つながっていない実物として残る
export async function bypassCable(itemId: number): Promise<BypassResult> {
  return parse(BypassResult, await apiFetch<unknown>(`/items/${itemId}/bypass`, { method: 'POST', body: {} }))
}

// 直接の線に、ケーブルをはさむ。元の結線は消え、元の a → ケーブル、ケーブル → 元の b の 2 つになる。
// 定義から作るときは、作ったケーブルを、開いている結線図（diagramId）の x、y に載せる
export async function insertCable(connectionId: number, via: ViaItem | ViaNew, diagramId: number): Promise<ConnectResult> {
  const body =
    via.item_id !== undefined
      ? { item_id: via.item_id, diagram_id: diagramId }
      : { definition_id: via.definition_id, x: via.x, y: via.y, diagram_id: diagramId }
  return parse(ConnectResult, await apiFetch<unknown>(`/connections/${connectionId}/via`, { method: 'POST', body }))
}

// 結線の端を、別の端子へ替える（挿し直し）。from はその結線の、どちらかの端。残る側は、a・b の同じ側のまま。
// 替えると結線の id は変わる（元の結線は消え、新しい結線が 1 つ返る）。to が from と同じなら、何も変えずに、いまの結線が返る
export async function moveConnection(connectionId: number, from: End, to: End): Promise<ConnectResult> {
  const body = { from: { item_id: from.item_id, port_id: from.port_id }, to: { item_id: to.item_id, port_id: to.port_id } }
  return parse(ConnectResult, await apiFetch<unknown>(`/connections/${connectionId}/move`, { method: 'POST', body }))
}

// ---- 部屋（配置図）。サーバはキーの組がちょうど合うものだけを受けるので、決まったキーだけを書き出す。
// 家具を足す・変える・消す、実物を置くは plan/editApi.ts（配置図の編集と一緒に、後から読み込む）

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

// 部屋の中の家具と実物の位置を、まとめて保存する（高さは変えない。向きと家具の大きさは、家具を回すときだけ）
export async function saveRoomLayout(roomId: number, layout: RoomLayout): Promise<void> {
  // 家具の大きさ（両方あるときだけ）と、実物の向きは、付いている行だけに書く（家具を回すとき）
  const body = {
    furniture: layout.furniture.map(({ id, x_cm, y_cm, width_cm, depth_cm }) =>
      width_cm === undefined || depth_cm === undefined ? { id, x_cm, y_cm } : { id, x_cm, y_cm, width_cm, depth_cm },
    ),
    items: layout.items.map(({ id, x_cm, y_cm, rotation }) => (rotation === undefined ? { id, x_cm, y_cm } : { id, x_cm, y_cm, rotation })),
  }
  await apiFetch<unknown>(`/rooms/${roomId}/layout`, { method: 'PUT', body })
}

// ---- 問い合わせの後始末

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
