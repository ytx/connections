import { MutationCache, onlineManager, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiFailure } from '../api/client'
import { API_CACHE } from '../api/kept'
import { noteResponse } from '../api/offline'
import type { Me } from '../api/session'
import { meKey } from './useMe'

export const codeOf = (e: unknown): string => (e instanceof ApiFailure ? e.error.code : 'UNKNOWN')

// 問い合わせは、つながらなかったときだけ、1 回だけ取り直す。ほかの誤りは、取り直しても同じ答えになる。
// 更新（mutation）は送り直さない（既定の 0 回）。サーバが処理した後に応答だけが途切れても「つながらない」に
// なるので、送り直すと、登録や写しが 2 つできる
// ブラウザが「オフライン」と言っているときは、取り直さない（取り直しは、通信が戻るまで止まり、誤りにならない。
// 端末の控えにも無いときに「通信がないため、表示できません」を出せなくなる。通信が戻ったら、TanStack Query の refetchOnReconnect と、
// 場所のページの useRefetchWhenOnline が取り直す）
const retry = (failureCount: number, error: unknown) => failureCount < 1 && codeOf(error) === 'NETWORK' && onlineManager.isOnline()

// ['me'] の user を null にする（案内の画面に切り替わる）
export function markSignedOut(client: QueryClient): void {
  client.setQueryData<Me>(meKey, (me) => (me ? { ...me, user: null } : me))
}

// ['me'] 以外の問い合わせの結果を捨てる（前の利用者のデータを、次の利用者に見せない）。
// ページが外れた後に呼ぶ。いま画面が使っている問い合わせ（案内の画面の版など）は残す。
// 使われている問い合わせを捨てると、画面がすぐに取り直すため
// あわせて、端末に残した API の応答（Service Worker の控え。api/kept.ts の API_CACHE）も消す
export function forgetUserData(client: QueryClient): void {
  client.removeQueries({ type: 'inactive', predicate: (q) => q.queryKey[0] !== meKey[0] })
  forgetCachedResponses()
}

// 端末に残した API の応答を消す（前の人の中身を、次の人に見せない）。Cache API が無い・使えないときは、何もしない。
// 控えを使っている印も消す（前の人の控えの帯を、次の人の画面や案内の画面に残さない）
export function forgetCachedResponses(): void {
  noteResponse(null)
  try {
    globalThis.caches?.delete(API_CACHE).catch(() => {})
  } catch {
    // 安全でない接続などで、caches に触れるだけで投げるブラウザがある
  }
}

export function createQueryClient(): QueryClient {
  // どの問い合わせ・更新でも、UNAUTHENTICATED を受け取ったら、ログインしていない状態にする
  const onError = (error: unknown) => {
    if (codeOf(error) === 'UNAUTHENTICATED') markSignedOut(client)
  }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    // offlineFirst：ブラウザが「オフライン」と言っていても、1 回は取りに行く（Service Worker が、端末の控えを返せる）。
    // 更新（mutation）は always：「オフライン」の間も止めずに送り、届かなければ、すぐ失敗にする（既定の online は、止めておいて、
    // 通信が戻ると後から送る。通信がないときの編集と、後からの送信はしない。設計書 5.19）
    defaultOptions: { queries: { retry, networkMode: 'offlineFirst' }, mutations: { networkMode: 'always' } },
  })
  return client
}
