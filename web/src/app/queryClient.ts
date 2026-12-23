import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { ApiFailure } from '../api/client'
import type { Me } from '../api/session'
import { meKey } from './useMe'

export const codeOf = (e: unknown): string => (e instanceof ApiFailure ? e.error.code : 'UNKNOWN')

// 問い合わせは、つながらなかったときだけ、1 回だけ取り直す。ほかの誤りは、取り直しても同じ答えになる。
// 更新（mutation）は送り直さない（既定の 0 回）。サーバが処理した後に応答だけが途切れても「つながらない」に
// なるので、送り直すと、登録や写しが 2 つできる
const retry = (failureCount: number, error: unknown) => failureCount < 1 && codeOf(error) === 'NETWORK'

// ['me'] の user を null にする（ログインの画面に切り替わる）
export function markSignedOut(client: QueryClient): void {
  client.setQueryData<Me>(meKey, (me) => (me ? { ...me, user: null } : me))
}

// ['me'] 以外の問い合わせの結果を捨てる（前の利用者のデータを、次の利用者に見せない）。
// ページが外れた後に呼ぶ。いま画面が使っている問い合わせ（ログインの画面の版など）は残す。
// 使われている問い合わせを捨てると、画面がすぐに取り直すため
export function forgetUserData(client: QueryClient): void {
  client.removeQueries({ type: 'inactive', predicate: (q) => q.queryKey[0] !== meKey[0] })
}

export function createQueryClient(): QueryClient {
  // どの問い合わせ・更新でも、UNAUTHENTICATED を受け取ったら、ログインしていない状態にする
  const onError = (error: unknown) => {
    if (codeOf(error) === 'UNAUTHENTICATED') markSignedOut(client)
  }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: { queries: { retry } },
  })
  return client
}
