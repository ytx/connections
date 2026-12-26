import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { apiFetch } from '../api/client'
import { parse } from '../definitions/api'
import { placeKeys } from './keys'
import { Place } from './placeTypes'

// 場所の一覧の API と後始末。図の API（api.ts）は Graph のスキーマを含むので、場所の一覧は、こちらだけを読み込む

const ListBody = z.object({ places: z.array(Place) })
const PlaceBody = z.object({ place: Place })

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
