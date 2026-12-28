// 通信がないときのための、API の応答の控え（設計書 5.19）。Service Worker（sw.ts）の中で使う。
// DOM にも Service Worker にも寄らない形で書く（Vitest で確かめる）。
// - 残すのは 3 つの GET だけ（/api/me、/api/places、/api/places/{id}/graph）。ほか（復元用のキー、公開の画面の応答など）には触らない
// - いつも先にサーバ。応答が来たら、それを画面へ渡し、200 なら控えを取り替える。401・404 なら、その道の控えを消す
// - サーバに届かない（通信の失敗、打ち切り）ときだけ、控えを返す。打ち切るのは、控えがあるときだけ。控えには、取得した時刻を付けて返す（画面が帯で知らせる）

// 置き場の名前と、残す道の判定は、画面と共通（api/kept.ts）
export { API_CACHE, isKept } from '../api/kept'

// 控えに付ける、取得した時刻（ISO 8601）
const FETCHED_AT = 'X-Connections-Fetched-At'
// 画面へ返す控えに付ける、その控えを取得した時刻（client.ts が読む）
const CACHED_AT = 'X-Connections-Cached-At'

type KeptCache = Pick<Cache, 'match' | 'put' | 'delete'>

type Deps = {
  fetch: typeof fetch
  // 置き場を開く。answer の始めに 1 回だけ呼び、最後まで同じ置き場を使う（途中で置き場が消されても
  // ＝利用者が替わった、遅れて届いた前の人の応答は、消された置き場に入るだけで、だれにも見えない。新しい置き場を作り直さない）
  open: () => Promise<KeptCache>
  now: () => Date
  // 控えがあるとき、この時間（ミリ秒）待っても応答が無ければ、打ち切って、控えを返す
  timeoutMs: number
}

// 本文とヘッダを写した新しい応答（Response のヘッダは、そのままでは書き替えられない）
async function withHeader(res: Response, name: string, value: string): Promise<Response> {
  const headers = new Headers(res.headers)
  headers.set(name, value)
  return new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers })
}

// このアプリの API の応答（JSON）か。200 でも、JSON でないもの（手前の防御の HTML など）は、良い控えと替えない
const isJson = (res: Response) => (res.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')

// 控えを残す要求に答える（isKept のものだけを渡す）
export async function answer(request: Request, deps: Deps): Promise<Response> {
  let cache: KeptCache
  try {
    cache = await deps.open()
  } catch {
    // 置き場を開けない（容量、ブラウザの保存の制限など）：控えなしで進む。サーバの応答を、そのまま返す
    // （届かなければ、その例外のまま。ここで投げると、通信があっても、毎回、通信の失敗になる）
    return deps.fetch(request)
  }
  // 先に、控えの有無を確かめる。探すのに失敗したら、控えは無いものとして扱う
  const kept = await cache.match(request).catch(() => undefined)
  // 控えがあるときだけ、待つ時間に上限を設ける（控えが無いときは、遅くても、サーバの応答を待つ）
  const controller = new AbortController()
  const timer = kept ? setTimeout(() => controller.abort(), deps.timeoutMs) : undefined
  let res: Response
  try {
    res = await deps.fetch(request, { signal: controller.signal })
  } catch (error) {
    // 届かない（通信の失敗、打ち切り）：控えがあれば、それを返す。無ければ、画面へは、通信の失敗のまま
    if (!kept) throw error
    return withHeader(kept, CACHED_AT, kept.headers.get(FETCHED_AT) ?? '')
  } finally {
    // 応答の頭が届いたら、打ち切らない（本文の読み込みは、画面に任せる）
    clearTimeout(timer)
  }

  // 200 で、JSON で、リダイレクトされていない応答だけを控えに書く
  if (res.status === 200 && isJson(res) && !res.redirected) {
    try {
      await cache.put(request, await withHeader(res.clone(), FETCHED_AT, deps.now().toISOString()))
    } catch {
      // 控えに書けない（容量など）：画面へは、そのまま返す。次に届いたときに、また書く
    }
  } else if (res.status === 401 || res.status === 404) {
    // 鍵が無効になった、場所が無くなった：古い中身を見せない
    await cache.delete(request).catch(() => false)
  }
  return res
}
