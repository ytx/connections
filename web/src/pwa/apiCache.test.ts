import { afterEach, describe, expect, test, vi } from 'vitest'
import { API_CACHE, answer, isKept } from './apiCache'

describe('isKept', () => {
  test.each([
    ['GET', '/api/me', true],
    ['GET', '/api/places', true],
    ['GET', '/api/places/3/graph', true],
    ['GET', '/api/places/3/graph?x=1', false],
    ['GET', '/api/places/0/graph', false],
    ['GET', '/api/places/03/graph', false],
    ['GET', '/api/account/key', false],
    ['GET', '/api/shared/abcdefghijklmnopqrstuvwxyz012345', false],
    ['GET', '/api/health', false],
    ['GET', '/api/me/', false],
    ['GET', '/api/places/3', false],
    ['POST', '/api/places', false],
    ['PUT', '/api/places/3/graph', false],
  ])('%s %s → %s', (method, path, kept) => {
    expect(isKept(method, path)).toBe(kept)
  })

  test('置き場の名前は connections-api', () => {
    expect(API_CACHE).toBe('connections-api')
  })
})

// Cache のにせもの（URL ごとに 1 つ）
function memoryCache() {
  const store = new Map<string, Response>()
  const key = (r: RequestInfo | URL) => (r instanceof Request ? r.url : String(r))
  return {
    store,
    match: vi.fn(async (r: RequestInfo | URL) => store.get(key(r))?.clone()),
    put: vi.fn(async (r: RequestInfo | URL, res: Response) => {
      store.set(key(r), res)
    }),
    delete: vi.fn(async (r: RequestInfo | URL) => store.delete(key(r))),
  }
}

const URL_GRAPH = 'https://connections.example.com/api/places/3/graph'
const NOW = new Date('2026-12-28T05:07:00.000Z')
const body = (v: unknown) => JSON.stringify(v)

function setup(fetchImpl: (req: Request, init?: RequestInit) => Promise<Response>) {
  const cache = memoryCache()
  const fetch = vi.fn(fetchImpl) as unknown as typeof globalThis.fetch
  // 置き場を開く（開いた回数を数える）
  const open = vi.fn(async () => cache)
  const deps = { fetch, open, now: () => NOW, timeoutMs: 8000 }
  return { cache, fetch, open, deps, request: new Request(URL_GRAPH) }
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

// 前に取った控え（取得した時刻のヘッダ付き）
function keep(cache: ReturnType<typeof memoryCache>, value: unknown, fetchedAt = '2026-12-27T01:02:03.000Z') {
  cache.store.set(URL_GRAPH, new Response(body(value), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Connections-Fetched-At': fetchedAt } }))
}

describe('answer', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('200：画面へは、もとの応答。控えを取り替え、写しに取得した時刻を付ける', async () => {
    const { cache, deps, request } = setup(async () => new Response(body({ v: 'new' }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }))
    keep(cache, { v: 'old' })
    const res = await answer(request, deps)
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Connections-Cached-At')).toBeNull()
    expect(res.headers.get('X-Connections-Fetched-At')).toBeNull()
    expect(await res.json()).toEqual({ v: 'new' })
    const kept = cache.store.get(URL_GRAPH)!
    expect(kept.headers.get('X-Connections-Fetched-At')).toBe('2026-12-28T05:07:00.000Z')
    expect(kept.headers.get('Content-Type')).toBe('application/json')
    expect(await kept.json()).toEqual({ v: 'new' })
  })

  test('届かない（例外）：控えに X-Connections-Cached-At（取得した時刻）を付けて返す', async () => {
    const { cache, deps, request } = setup(async () => {
      throw new TypeError('Failed to fetch')
    })
    keep(cache, { v: 'old' })
    const res = await answer(request, deps)
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Connections-Cached-At')).toBe('2026-12-27T01:02:03.000Z')
    expect(res.headers.get('Content-Type')).toBe('application/json')
    expect(await res.json()).toEqual({ v: 'old' })
    expect(cache.put).not.toHaveBeenCalled()
  })

  test('届かず（通信の失敗）、控えも無ければ、例外をそのまま投げる', async () => {
    const error = new TypeError('Failed to fetch')
    const { deps, request } = setup(async () => {
      throw error
    })
    await expect(answer(request, deps)).rejects.toBe(error)
  })

  test('8 秒待っても応答が無ければ打ち切り、控えを返す', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    const { cache, deps, request } = setup(
      (_req, init) =>
        new Promise((_resolve, reject) => {
          signal = init?.signal ?? undefined
          signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    keep(cache, { v: 'old' })
    const pending = answer(request, deps)
    await vi.advanceTimersByTimeAsync(7999)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(signal?.aborted).toBe(true)
    const res = await pending
    expect(res.headers.get('X-Connections-Cached-At')).toBe('2026-12-27T01:02:03.000Z')
    expect(await res.json()).toEqual({ v: 'old' })
  })

  test('控えが無いときは、8 秒を過ぎても打ち切らず、後から届いた応答を返し、控えに入れる', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    let deliver: ((res: Response) => void) | undefined
    const { cache, deps, request } = setup(
      (_req, init) =>
        new Promise((resolve, reject) => {
          signal = init?.signal ?? undefined
          deliver = resolve
          signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const pending = answer(request, deps)
    await vi.advanceTimersByTimeAsync(20000)
    expect(signal?.aborted ?? false).toBe(false)
    deliver?.(new Response(body({ v: 'late' }), { status: 200, headers: JSON_HEADERS }))
    const res = await pending
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Connections-Cached-At')).toBeNull()
    expect(await res.json()).toEqual({ v: 'late' })
    expect(cache.put).toHaveBeenCalledTimes(1)
    expect(await cache.store.get(URL_GRAPH)!.clone().json()).toEqual({ v: 'late' })
  })

  // 置き場を開けない（容量、ブラウザの保存の制限など）：控えなしで進む。サーバの応答を、そのまま返す
  test.each([
    [200, JSON_HEADERS],
    [404, JSON_HEADERS],
    [500, { 'Content-Type': 'text/html' }],
  ])('置き場を開けなくても、サーバの応答（%i）が、そのまま返る', async (status, headers) => {
    const { open, fetch, deps, request } = setup(async () => new Response(body({ s: status }), { status, headers }))
    open.mockRejectedValue(new DOMException('denied', 'SecurityError'))
    const res = await answer(request, deps)
    expect(res.status).toBe(status)
    expect(res.headers.get('X-Connections-Cached-At')).toBeNull()
    expect(await res.json()).toEqual({ s: status })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test('置き場を開けず、サーバにも届かないときは、届かなかった例外を投げる', async () => {
    const error = new TypeError('Failed to fetch')
    const { open, deps, request } = setup(async () => {
      throw error
    })
    open.mockRejectedValue(new DOMException('denied', 'SecurityError'))
    await expect(answer(request, deps)).rejects.toBe(error)
  })

  test('届かず、控えを探すのにも失敗したら、届かなかった例外を投げる', async () => {
    const error = new TypeError('Failed to fetch')
    const { cache, deps, request } = setup(async () => {
      throw error
    })
    keep(cache, { v: 'old' })
    cache.match.mockRejectedValue(new DOMException('broken', 'UnknownError'))
    await expect(answer(request, deps)).rejects.toBe(error)
  })

  test.each([401, 404])('%i：控えを消し、応答はそのまま', async (status) => {
    const { cache, deps, request } = setup(async () => new Response(body({ error: { code: 'X', message: 'x' } }), { status }))
    keep(cache, { v: 'old' })
    const res = await answer(request, deps)
    expect(res.status).toBe(status)
    expect(res.headers.get('X-Connections-Cached-At')).toBeNull()
    expect(cache.delete).toHaveBeenCalledTimes(1)
    expect(cache.store.has(URL_GRAPH)).toBe(false)
    expect(cache.put).not.toHaveBeenCalled()
  })

  test('500：控えに触らず、応答は 500 のまま（控えを返さない）', async () => {
    const { cache, deps, request } = setup(async () => new Response('<html>', { status: 500 }))
    keep(cache, { v: 'old' })
    const res = await answer(request, deps)
    expect(res.status).toBe(500)
    expect(res.headers.get('X-Connections-Cached-At')).toBeNull()
    expect(await res.text()).toBe('<html>')
    expect(cache.put).not.toHaveBeenCalled()
    expect(cache.delete).not.toHaveBeenCalled()
    expect(cache.store.has(URL_GRAPH)).toBe(true)
  })

  test('控えに書けなくても（容量など）、画面へは、もとの応答を返す', async () => {
    const { cache, deps, request } = setup(async () => new Response(body({ v: 'new' }), { status: 200, headers: JSON_HEADERS }))
    cache.put.mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
    const res = await answer(request, deps)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ v: 'new' })
  })

  test('200 でも、JSON でない応答は、控えに書かない（良い控えを残す）。画面へは、そのまま返す', async () => {
    const { cache, deps, request } = setup(async () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }))
    keep(cache, { v: 'old' })
    const res = await answer(request, deps)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('<html>')
    expect(cache.put).not.toHaveBeenCalled()
    expect(await cache.store.get(URL_GRAPH)!.clone().json()).toEqual({ v: 'old' })
  })

  test('200 でも、Content-Type が無い応答は、控えに書かない', async () => {
    const { cache, deps, request } = setup(async () => new Response(body({ v: 'new' }), { status: 200 }))
    await answer(request, deps)
    expect(cache.put).not.toHaveBeenCalled()
  })

  test('Content-Type に charset が付いた JSON は、控えに書く', async () => {
    const { cache, deps, request } = setup(async () => new Response(body({ v: 'new' }), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }))
    await answer(request, deps)
    expect(cache.put).toHaveBeenCalledTimes(1)
  })

  test('200 でも、リダイレクトされた応答は、控えに書かない。画面へは、そのまま返す', async () => {
    const { cache, deps, request } = setup(async () => {
      const res = new Response(body({ v: 'new' }), { status: 200, headers: JSON_HEADERS })
      Object.defineProperty(res, 'redirected', { value: true })
      return res
    })
    keep(cache, { v: 'old' })
    const res = await answer(request, deps)
    expect(await res.json()).toEqual({ v: 'new' })
    expect(cache.put).not.toHaveBeenCalled()
  })

  // 置き場は、answer の始めに 1 回だけ開き、最後まで同じものを使う。途中で置き場が消されても（利用者が替わった）、
  // 遅れて届いた前の人の応答は、消された置き場に入るだけで、新しい置き場を作り直さない
  test.each([
    ['200', async () => new Response(body({ v: 'new' }), { status: 200, headers: JSON_HEADERS })],
    ['404', async () => new Response(body({ error: { code: 'NOT_FOUND', message: 'x' } }), { status: 404 })],
    [
      '届かない',
      async () => {
        throw new TypeError('Failed to fetch')
      },
    ],
  ])('1 回の answer で、置き場を開くのは 1 回（%s）。開くのは、サーバへ送る前', async (_name, impl) => {
    const order: string[] = []
    const { cache, open, deps, request } = setup(async () => {
      order.push('fetch')
      return impl()
    })
    open.mockImplementation(async () => {
      order.push('open')
      return cache
    })
    keep(cache, { v: 'old' })
    await answer(request, deps)
    expect(open).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['open', 'fetch'])
  })
})
