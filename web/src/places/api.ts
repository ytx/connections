import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { apiFetch } from '../api/client'
import { parse } from '../definitions/api'
import {
  AddedItem,
  ConnectResult,
  Graph,
  Item,
  Place,
  type ConnectInput,
  type ItemUpdate,
  type NewItem,
  type Position,
  type SwapWith,
  type Via,
} from './types'

// 問い合わせのキー。どれも ['places'] で始まる（まとめて古い扱いにできる）
export const placeKeys = {
  all: ['places'] as const,
  list: () => ['places', 'list'] as const,
  graph: (id: number) => ['places', id, 'graph'] as const,
}

const ListBody = z.object({ places: z.array(Place) })
const PlaceBody = z.object({ place: Place })
const ItemBody = z.object({ item: Item })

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
