import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { ApiFailure, apiFetch } from '../api/client'
import { Detail, DiffResponse, Summary, type DefinitionInput, type Kind, type MergeBody } from './types'

// 「探す」の条件
export type CatalogParams = { q: string; kind: Kind | ''; page: number }

// 問い合わせのキー。どれも ['definitions'] で始まる（まとめて古い扱いにできる）
export const definitionKeys = {
  all: ['definitions'] as const,
  mine: () => ['definitions', 'mine'] as const,
  detail: (id: number) => ['definitions', 'detail', id] as const,
  catalog: (params: CatalogParams) => ['definitions', 'catalog', params] as const,
  diff: (id: number, otherId: number) => ['definitions', 'diff', id, otherId] as const,
}

const ListBody = z.object({ definitions: z.array(Summary) })
const DetailBody = z.object({ definition: Detail })
const CatalogBody = z.object({ definitions: z.array(Summary), page: z.int(), has_more: z.boolean() })

// 応答の形を確かめる。違えば UNKNOWN（場所の API も使う）
export function parse<T>(schema: z.ZodMiniType<T>, body: unknown): T {
  const r = schema.safeParse(body)
  if (!r.success) throw new ApiFailure({ status: 200, code: 'UNKNOWN', message: '', fields: {} })
  return r.data
}

export async function listMine(): Promise<Summary[]> {
  return parse(ListBody, await apiFetch<unknown>('/definitions')).definitions
}

export async function getDefinition(id: number): Promise<Detail> {
  return parse(DetailBody, await apiFetch<unknown>(`/definitions/${id}`)).definition
}

export async function createDefinition(input: DefinitionInput): Promise<Detail> {
  return parse(DetailBody, await apiFetch<unknown>('/definitions', { method: 'POST', body: input })).definition
}

// version は、読んだときの版番号。違っていれば 409 VERSION_CONFLICT
export async function updateDefinition(id: number, version: number, input: DefinitionInput): Promise<Detail> {
  const body = { ...input, version }
  return parse(DetailBody, await apiFetch<unknown>(`/definitions/${id}`, { method: 'PUT', body })).definition
}

export async function deleteDefinition(id: number): Promise<void> {
  await apiFetch<unknown>(`/definitions/${id}`, { method: 'DELETE' })
}

// 探す条件の問い合わせ（?q=…&kind=…&page=…）。語と種類は、空なら書かない。
// API にも、画面の URL にも、同じ形で使う
export function catalogSearch({ q, kind, page }: CatalogParams): URLSearchParams {
  const s = new URLSearchParams()
  if (q !== '') s.set('q', q)
  if (kind !== '') s.set('kind', kind)
  s.set('page', String(page))
  return s
}

export async function searchCatalog(params: CatalogParams): Promise<z.infer<typeof CatalogBody>> {
  return parse(CatalogBody, await apiFetch<unknown>(`/catalog?${catalogSearch(params).toString()}`))
}

// ほかの人の定義の写しを、自分の定義として作る
export async function copyDefinition(id: number): Promise<Detail> {
  return parse(DetailBody, await apiFetch<unknown>(`/definitions/${id}/copy`, { method: 'POST' })).definition
}

// 自分の定義（id）と相手の定義（otherId）の差分
export async function getDiff(id: number, otherId: number): Promise<DiffResponse> {
  return parse(DiffResponse, await apiFetch<unknown>(`/definitions/${id}/diff?other=${otherId}`))
}

// 選んだ差分を、自分の定義に取り込む
export async function mergeDefinition(id: number, body: MergeBody): Promise<Detail> {
  return parse(DetailBody, await apiFetch<unknown>(`/definitions/${id}/merge`, { method: 'POST', body })).definition
}

const isDetailOf = (key: readonly unknown[], id: number) => key[1] === 'detail' && key[2] === id

// 保存の後。その定義は応答で書き換え、ほかの定義の問い合わせ（一覧、探す、写しを持つ定義）は取り直す
export function afterSave(client: QueryClient, saved: Detail): Promise<void> {
  client.setQueryData(definitionKeys.detail(saved.id), saved)
  return client.invalidateQueries({ queryKey: definitionKeys.all, predicate: (q) => !isDetailOf(q.queryKey, saved.id) })
}

// 削除の後。その定義の結果は捨て、ほかは取り直す。消した定義のページから移った後に呼ぶ
// （ページが残っているうちに捨てると、そのページが取り直して 404 になる）
export function afterDelete(client: QueryClient, id: number): Promise<void> {
  client.removeQueries({ queryKey: definitionKeys.detail(id), exact: true })
  return client.invalidateQueries({ queryKey: definitionKeys.all })
}

// URL の :id を数にする。正の整数でなければ null（問い合わせずに「見つかりません」を出す）
export function idFromParam(raw: string | undefined): number | null {
  return raw !== undefined && /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : null
}
