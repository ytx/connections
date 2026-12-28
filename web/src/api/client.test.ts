import { afterEach, describe, expect, test } from 'vitest'
import { ApiFailure, apiFetch } from './client'
import { getCachedAt, noteResponse } from './offline'

type Call = { url: string; init: RequestInit }

function recorder(res: () => Response | Promise<Response>): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} })
    return res()
  }) as typeof fetch
  return { fetchImpl, calls }
}

const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200 })
const headerOf = (init: RequestInit, name: string) => new Headers(init.headers).get(name)

describe('apiFetch', () => {
  test('GET は X-Connections-Request を付けない。URL は /api + path、credentials は same-origin', async () => {
    const { fetchImpl, calls } = recorder(ok)
    await apiFetch('/me', undefined, fetchImpl)
    expect(calls[0].url).toBe('/api/me')
    expect(headerOf(calls[0].init, 'X-Connections-Request')).toBeNull()
    expect(calls[0].init.credentials).toBe('same-origin')
  })

  test('POST と DELETE は X-Connections-Request: 1 を付ける', async () => {
    const { fetchImpl, calls } = recorder(ok)
    await apiFetch('/auth/logout', { method: 'POST' }, fetchImpl)
    await apiFetch('/me', { method: 'DELETE' }, fetchImpl)
    expect(headerOf(calls[0].init, 'X-Connections-Request')).toBe('1')
    expect(headerOf(calls[1].init, 'X-Connections-Request')).toBe('1')
    expect(calls[1].init.credentials).toBe('same-origin')
  })

  test('body があれば JSON と Content-Type を付ける', async () => {
    const { fetchImpl, calls } = recorder(ok)
    await apiFetch('/account/restore', { method: 'POST', body: { key: 'cxk1_x' } }, fetchImpl)
    expect(headerOf(calls[0].init, 'Content-Type')).toBe('application/json')
    expect(calls[0].init.body).toBe('{"key":"cxk1_x"}')
  })

  test('誤りの形の本文は ApiFailure になる', async () => {
    const body = { error: { code: 'INVALID_KEY', message: 'x' } }
    const { fetchImpl } = recorder(() => new Response(JSON.stringify(body), { status: 401 }))
    const err = await apiFetch('/account/restore', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiFailure)
    expect((err as ApiFailure).error.status).toBe(401)
    expect((err as ApiFailure).error.code).toBe('INVALID_KEY')
  })

  test('本文が HTML の 500 は code UNKNOWN', async () => {
    const { fetchImpl } = recorder(() => new Response('<html>', { status: 500 }))
    const err = await apiFetch('/me', undefined, fetchImpl).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiFailure)
    expect((err as ApiFailure).error.status).toBe(500)
    expect((err as ApiFailure).error.code).toBe('UNKNOWN')
  })

  test('つながらなければ status 0、code NETWORK', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('network')
    }) as typeof fetch
    const err = await apiFetch('/me', undefined, fetchImpl).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiFailure)
    expect((err as ApiFailure).error.status).toBe(0)
    expect((err as ApiFailure).error.code).toBe('NETWORK')
  })

  test('422 の error.fields は ApiFailure.error.fields に入る', async () => {
    const body = { error: { code: 'VALIDATION', message: 'x', fields: { name: '名前を入れてください' } } }
    const { fetchImpl } = recorder(() => new Response(JSON.stringify(body), { status: 422 }))
    const err = await apiFetch('/definitions', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.code).toBe('VALIDATION')
    expect((err as ApiFailure).error.fields).toEqual({ name: '名前を入れてください' })
  })

  test('error.fields が無ければ fields は {}', async () => {
    const body = { error: { code: 'NOT_FOUND', message: 'x' } }
    const { fetchImpl } = recorder(() => new Response(JSON.stringify(body), { status: 404 }))
    const err = await apiFetch('/definitions/9', undefined, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.fields).toEqual({})
  })

  test('つながらないとき、HTML の 500 のときも fields は {}', async () => {
    const { fetchImpl } = recorder(() => new Response('<html>', { status: 500 }))
    const err = await apiFetch('/me', undefined, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.fields).toEqual({})
  })

  test('403 で本文が HTML なら code BLOCKED（サーバの手前の防御が止めた）', async () => {
    const { fetchImpl } = recorder(() => new Response('<html><body>Forbidden</body></html>', { status: 403 }))
    const err = await apiFetch('/definitions', { method: 'POST', body: { name: 'x' } }, fetchImpl).catch(
      (e: unknown) => e,
    )
    expect((err as ApiFailure).error.status).toBe(403)
    expect((err as ApiFailure).error.code).toBe('BLOCKED')
  })

  test('403 で本文がこのアプリの誤りの形なら、そのコード', async () => {
    const body = { error: { code: 'CSRF', message: 'x' } }
    const { fetchImpl } = recorder(() => new Response(JSON.stringify(body), { status: 403 }))
    const err = await apiFetch('/auth/logout', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.code).toBe('CSRF')
  })

  // 誤りの本文の形を確かめる（前の zod の形と同じ）。形が違えば UNKNOWN
  test.each([
    ['error が null', { error: null }],
    ['error が配列', { error: [] }],
    ['code が数', { error: { code: 1, message: 'x' } }],
    ['fields が配列', { error: { code: 'VALIDATION', message: 'x', fields: [] } }],
    ['fields が null', { error: { code: 'VALIDATION', message: 'x', fields: null } }],
    ['fields の値が数', { error: { code: 'VALIDATION', message: 'x', fields: { name: 1 } } }],
  ])('誤りの本文の形が違えば（%s）、code UNKNOWN', async (_name, body) => {
    const { fetchImpl } = recorder(() => new Response(JSON.stringify(body), { status: 422 }))
    const err = await apiFetch('/definitions', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.code).toBe('UNKNOWN')
    expect((err as ApiFailure).error.fields).toEqual({})
  })

  test('fields の鍵が "__proto__" のものは、確かめる前に飛ばし、結果にも入れない', async () => {
    const text = '{"error":{"code":"VALIDATION","message":"x","fields":{"__proto__":1}}}'
    const { fetchImpl } = recorder(() => new Response(text, { status: 422 }))
    const err = await apiFetch('/definitions', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.code).toBe('VALIDATION')
    expect((err as ApiFailure).error.fields).toEqual({})
    expect(Object.keys((err as ApiFailure).error.fields)).toEqual([])
    expect(Object.getPrototypeOf((err as ApiFailure).error.fields)).toBe(Object.prototype)
  })

  test('fields の "__proto__" の値が文字でも入れず、ほかの欄は残す', async () => {
    const text = '{"error":{"code":"VALIDATION","message":"x","fields":{"__proto__":"y","name":"名前を入れてください"}}}'
    const { fetchImpl } = recorder(() => new Response(text, { status: 422 }))
    const err = await apiFetch('/definitions', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect((err as ApiFailure).error.fields).toEqual({ name: '名前を入れてください' })
    expect(Object.getPrototypeOf((err as ApiFailure).error.fields)).toBe(Object.prototype)
  })
})

// 控えを使っているか（Service Worker が付ける X-Connections-Cached-At）を、残す 3 つの道の GET の、成功の応答ごとに知らせる
describe('apiFetch と控えの印', () => {
  afterEach(() => {
    noteResponse(null)
  })
  const AT = '2026-12-27T01:02:03.000Z'
  const cached = (at: string, status = 200) => () =>
    new Response(JSON.stringify({ ok: true }), { status, headers: { 'X-Connections-Cached-At': at } })
  const plain = (status: number) => () => new Response(JSON.stringify({ error: { code: 'X', message: 'x' } }), { status })

  test.each(['/me', '/places', '/places/3/graph'])('残す道（%s）の GET：ヘッダがあれば、その値が入る。無い成功の応答で null に戻る', async (path) => {
    await apiFetch(path, undefined, recorder(cached(AT)).fetchImpl)
    expect(getCachedAt()).toBe(AT)
    await apiFetch(path, undefined, recorder(ok).fetchImpl)
    expect(getCachedAt()).toBeNull()
  })

  test('残さない道の GET（/health、定義の検索、問い合わせの文字列つき）では変わらない', async () => {
    noteResponse(AT)
    for (const path of ['/health', '/definitions?q=x', '/places/3/graph?x=1', '/account/key', '/shared/abc']) {
      await apiFetch(path, undefined, recorder(ok).fetchImpl)
      expect(getCachedAt()).toBe(AT)
    }
  })

  test.each([500, 503, 403, 404, 401])('残す道の GET でも、成功でない応答（%i）では変わらない', async (status) => {
    noteResponse(AT)
    await apiFetch('/places/3/graph', undefined, recorder(plain(status)).fetchImpl).catch(() => {})
    expect(getCachedAt()).toBe(AT)
  })

  test('GET 以外（POST、PUT、DELETE）では変わらない', async () => {
    noteResponse(AT)
    for (const method of ['POST', 'PUT', 'DELETE']) {
      await apiFetch('/places', { method }, recorder(ok).fetchImpl)
      expect(getCachedAt()).toBe(AT)
    }
    noteResponse(null)
    await apiFetch('/places', { method: 'POST' }, recorder(cached(AT)).fetchImpl)
    expect(getCachedAt()).toBeNull()
  })

  test('つながらない（NETWORK）ときは変わらない', async () => {
    noteResponse(AT)
    const fetchImpl = (async () => {
      throw new TypeError('network')
    }) as typeof fetch
    await apiFetch('/places', undefined, fetchImpl).catch(() => {})
    expect(getCachedAt()).toBe(AT)
  })
})
