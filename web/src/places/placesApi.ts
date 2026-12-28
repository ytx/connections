import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { apiFetch, parse } from '../api/client'
import { placeKeys } from './keys'
import { Place } from './placeTypes'

// 場所の一覧の API と後始末。図の API（api.ts）は Graph のスキーマを含むので、場所の一覧は、こちらだけを読み込む

const ListBody = z.object({ places: z.array(Place) })
const PlaceBody = z.object({ place: Place })
const ShareBody = z.object({ token: z.string() })

// 場所のモーダルの書き込み（作る、名前を変える、消す、公開リンク）の印。どれかを送っている間は、モーダルを閉じず、ほかの書き込みも押せない
export const placeEditKey = ['places', 'edit'] as const

// いちばん新しく変えた場所（Landing の送り先と、いまの場所を消した後の移り先）。
// updated_at は、サーバが同じ形（ISO 8601、UTC）で返すので、文字の比べで新しさが分かる。同じ時刻（秒まで）なら、後に作った場所
export function newestPlace(places: Place[]): Place | null {
  const newer = (p: Place, a: Place) => p.updated_at > a.updated_at || (p.updated_at === a.updated_at && p.id > a.id)
  return places.reduce<Place | null>((a, p) => (a === null || newer(p, a) ? p : a), null)
}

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

// 公開リンクを作る・作り直す（いつも新しい合言葉。前の合言葉は開けなくなる）。新しい合言葉を返す
export async function putShare(id: number): Promise<string> {
  return parse(ShareBody, await apiFetch<unknown>(`/places/${id}/share`, { method: 'PUT' })).token
}

// 公開リンクを無効にする
export async function deleteShare(id: number): Promise<void> {
  await apiFetch<unknown>(`/places/${id}/share`, { method: 'DELETE' })
}

// 公開リンクを作った・作り直した・無効にした後。場所の一覧の問い合わせの、その場所の合言葉を書き替える（取り直さない）
export function afterShareChanged(client: QueryClient, id: number, token: string | null): void {
  client.setQueryData<Place[]>(placeKeys.list(), (list) => list?.map((p) => (p.id === id ? { ...p, share_token: token } : p)))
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
