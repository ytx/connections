import { apiFetch, parse } from '../api/client'
import { Graph } from '../places/types'

// 公開リンクの API（設計書 5.19）。鍵（Cookie）が無くても読める。鍵を使うほかの API は、公開の画面から呼ばない

// 問い合わせのキー。['places'] で始めない（場所の問い合わせとは別のもの。持ち主の場所の一覧や graph と混ぜない）
export const sharedKeys = {
  graph: (token: string) => ['shared', token] as const,
}

// 公開リンクの場所の内容。応答は GET /api/places/{id}/graph と同じ形（同じ検査）。
// 合言葉が、形が違う・無い・無効にされた、は、どれも 404（NOT_FOUND）
export async function getShared(token: string): Promise<Graph> {
  return parse(Graph, await apiFetch<unknown>(`/shared/${encodeURIComponent(token)}`))
}
