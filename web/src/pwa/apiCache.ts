// 通信がないときのための、API の応答の控え（設計書 5.19）。Service Worker（sw.ts）の中で使う。
// DOM にも Service Worker にも寄らない形で書く（Vitest で確かめる）。
// - 残すのは 3 つの GET だけ（/api/me、/api/places、/api/places/{id}/graph）。ほか（復元用のキー、公開の画面の応答など）には触らない
// - いつも先にサーバ。応答が来たら、それを画面へ渡し、200 なら控えを取り替える。401・404 なら、その道の控えを消す
// - サーバに届かない（通信の失敗、打ち切り）ときだけ、控えを返す。控えには、取得した時刻を付けて返す（画面が帯で知らせる）

// 控えの置き場の名前（queryClient.ts の forgetUserData も、この名前で消す）
export const API_CACHE = 'connections-api'

// 控えに付ける、取得した時刻（ISO 8601）
const FETCHED_AT = 'X-Connections-Fetched-At'
// 画面へ返す控えに付ける、その控えを取得した時刻（client.ts が読む）
const CACHED_AT = 'X-Connections-Cached-At'

// 残す道（問い合わせの文字列が付いたものは、合わない）
const KEPT = /^\/api\/(?:me|places|places\/[1-9][0-9]*\/graph)$/

// 控えを残す要求か
export function isKept(method: string, pathname: string): boolean {
  return method === 'GET' && KEPT.test(pathname)
}

type Deps = {
  fetch: typeof fetch
  cache: Pick<Cache, 'match' | 'put' | 'delete'>
  now: () => Date
  // この時間（ミリ秒）待っても応答が無ければ、打ち切って、控えを返す
  timeoutMs: number
}

// 本文とヘッダを写した新しい応答（Response のヘッダは、そのままでは書き替えられない）
async function withHeader(res: Response, name: string, value: string): Promise<Response> {
  const headers = new Headers(res.headers)
  headers.set(name, value)
  return new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers })
}

// 控えを残す要求に答える（isKept のものだけを渡す）
export async function answer(request: Request, deps: Deps): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs)
  let res: Response
  try {
    res = await deps.fetch(request, { signal: controller.signal })
  } catch (error) {
    // 届かない（通信の失敗、打ち切り）：控えがあれば、それを返す。無ければ、画面へは、通信の失敗のまま
    const kept = await deps.cache.match(request)
    if (!kept) throw error
    return withHeader(kept, CACHED_AT, kept.headers.get(FETCHED_AT) ?? '')
  } finally {
    // 応答の頭が届いたら、打ち切らない（本文の読み込みは、画面に任せる）
    clearTimeout(timer)
  }

  if (res.status === 200) {
    try {
      await deps.cache.put(request, await withHeader(res.clone(), FETCHED_AT, deps.now().toISOString()))
    } catch {
      // 控えに書けない（容量など）：画面へは、そのまま返す。次に届いたときに、また書く
    }
  } else if (res.status === 401 || res.status === 404) {
    // 鍵が無効になった、場所が無くなった：古い中身を見せない
    await deps.cache.delete(request).catch(() => false)
  }
  return res
}
