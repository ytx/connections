import { z } from 'zod/mini'
import { apiFetch, parse } from '../api/client'
import { Direction, Kind } from '../definitions/types'

// 管理の API（設計書 5.16「管理の画面」。サーバの ReviewController と同じ形）。管理者でなければ、どれも 404

// 一覧で選べる状態（公開していない private は、管理の対象でない）
export const REVIEW_STATES = ['pending', 'held', 'rejected', 'published'] as const
export const ReviewState = z.enum(REVIEW_STATES)
export type ReviewState = z.infer<typeof ReviewState>

// 一覧の 1 ページの件数（サーバの page_size と同じ）
export const PAGE_SIZE = 20

const ReviewPort = z.object({ label: z.string(), shape: z.string(), gender: z.string(), standard: z.string(), direction: Direction })
export type ReviewPort = z.infer<typeof ReviewPort>

// 一覧の行。持ち主は入らない。reason は Claude か管理者が書いた理由（decided_by で見分ける）
export const ReviewRow = z.object({
  id: z.int(),
  kind: Kind,
  maker: z.string(),
  model: z.string(),
  name: z.string(),
  purchase_url: z.nullable(z.string()),
  manual_url: z.nullable(z.string()),
  memo: z.string(),
  width_cm: z.nullable(z.number()),
  depth_cm: z.nullable(z.number()),
  height_cm: z.nullable(z.number()),
  cable_length_cm: z.nullable(z.number()),
  ports: z.array(ReviewPort),
  publish: z.object({
    state: ReviewState,
    reason: z.nullable(z.string()),
    decided_by: z.nullable(z.enum(['claude', 'admin'])),
    decided_at: z.nullable(z.string()),
    requested_at: z.nullable(z.string()),
  }),
  // 中身のハッシュ。決めるときに送り返す（見た後に持ち主が直していたら、サーバが 409 CHANGED で断る）
  content_hash: z.string(),
})
export type ReviewRow = z.infer<typeof ReviewRow>

const ListBody = z.object({
  definitions: z.array(ReviewRow),
  counts: z.object({ pending: z.int(), held: z.int(), rejected: z.int(), published: z.int() }),
  page: z.int(),
  page_size: z.int(),
})
export type ReviewList = z.infer<typeof ListBody>

const DecideBody = z.object({ definition: ReviewRow })

// Claude に 1 件を確かめさせた結果。failed は、確認待ちのまま（通信の失敗、時間切れ、見せている間に持ち主が変えた）
const AskBody = z.object({ result: z.enum(['published', 'rejected', 'held', 'failed']), reason: z.nullable(z.string()) })
export type AskResult = z.infer<typeof AskBody>

// 問い合わせのキー。どれも ['review'] で始まる（決めた後に、まとめて取り直す）
export const reviewKeys = {
  all: ['review'] as const,
  list: (state: ReviewState, page: number) => ['review', state, page] as const,
}

export async function listReview(state: ReviewState, page: number): Promise<ReviewList> {
  return parse(ListBody, await apiFetch<unknown>(`/review/definitions?state=${state}&page=${page}`))
}

// 確認待ちの id を、古い順に、limit 件まで（ページを順に読み、limit に届いたら止める）。「まとめて確認する」の始めに、1 度だけ読む
export async function listAllPending(limit = 200): Promise<number[]> {
  const ids: number[] = []
  for (let page = 1; ; page++) {
    const body = await listReview('pending', page)
    ids.push(...body.definitions.map((d) => d.id))
    if (ids.length >= limit) return ids.slice(0, limit)
    if (body.definitions.length === 0 || body.counts.pending <= page * body.page_size) return ids
  }
}

// 管理者が決める。公開しない（reject）ときは、理由が要る。見た行の中身のハッシュを添える
export async function decideReview(row: ReviewRow, decision: 'publish' | 'reject', reason?: string): Promise<ReviewRow> {
  const body = decision === 'reject' ? { decision, reason, content_hash: row.content_hash } : { decision, content_hash: row.content_hash }
  return parse(DecideBody, await apiFetch<unknown>(`/review/definitions/${row.id}/decide`, { method: 'POST', body })).definition
}

// Claude に 1 件を確かめさせる（1 件に、最大 25 秒ほどかかる）
export async function askReview(id: number): Promise<AskResult> {
  return parse(AskBody, await apiFetch<unknown>(`/review/definitions/${id}/ask`, { method: 'POST' }))
}
