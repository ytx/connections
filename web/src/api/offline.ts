import { useSyncExternalStore } from 'react'

// 通信がないとき（設計書 5.19）。Service Worker が、サーバに届かずに端末の控えを返したとき、応答に
// X-Connections-Cached-At（その控えを取得した時刻。ISO 8601）を付ける。client.ts が GET の応答ごとに、その値を知らせる。
// 値が null でない間は、控えを使っている（画面は、帯で知らせ、図を読み取り専用にする）。
// この部分は、最初に読み込む JavaScript に入る（小さく保つ）

let cachedAt: string | null = null
const listeners = new Set<() => void>()

// GET の応答を受けたときに呼ぶ（ヘッダの値。無ければ null）。値が変わったときだけ知らせる
export function noteResponse(value: string | null): void {
  if (value === cachedAt) return
  cachedAt = value
  for (const listener of listeners) listener()
}

export const getCachedAt = (): string | null => cachedAt

export function subscribeCachedAt(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// 控えを取得した時刻（控えを使っていなければ null）
export const useCachedAt = (): string | null => useSyncExternalStore(subscribeCachedAt, getCachedAt)
