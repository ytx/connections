import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { ApiFailure, apiFetch } from '../api/client'
import { Detail, Summary, type DefinitionInput, type Kind } from './types'

// 「探す」の条件（Task 7 で使う）
export type CatalogParams = { q: string; kind: Kind | ''; page: number }

// 問い合わせのキー。どれも ['definitions'] で始まる（まとめて古い扱いにできる）
export const definitionKeys = {
  all: ['definitions'] as const,
  mine: () => ['definitions', 'mine'] as const,
  detail: (id: number) => ['definitions', 'detail', id] as const,
  catalog: (params: CatalogParams) => ['definitions', 'catalog', params] as const,
}

const ListBody = z.object({ definitions: z.array(Summary) })
const DetailBody = z.object({ definition: Detail })

// 応答の形を確かめる。違えば UNKNOWN
function parse<T>(schema: z.ZodMiniType<T>, body: unknown): T {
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
