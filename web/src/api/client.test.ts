import { describe, expect, test } from 'vitest'
import { ApiFailure, apiFetch } from './client'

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
    await apiFetch('/auth/google', { method: 'POST', body: { credential: 'tok' } }, fetchImpl)
    expect(headerOf(calls[0].init, 'Content-Type')).toBe('application/json')
    expect(calls[0].init.body).toBe('{"credential":"tok"}')
  })

  test('誤りの形の本文は ApiFailure になる', async () => {
    const body = { error: { code: 'INVALID_CREDENTIAL', message: 'x' } }
    const { fetchImpl } = recorder(() => new Response(JSON.stringify(body), { status: 401 }))
    const err = await apiFetch('/auth/google', { method: 'POST' }, fetchImpl).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiFailure)
    expect((err as ApiFailure).error.status).toBe(401)
    expect((err as ApiFailure).error.code).toBe('INVALID_CREDENTIAL')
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
})
