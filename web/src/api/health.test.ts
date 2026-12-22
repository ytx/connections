import { describe, expect, test } from 'vitest'
import { fetchHealth } from './health'

const UNKNOWN = { ok: false, db: false, release: 'unknown' }

function stub(body: string, status = 200): typeof fetch {
  return (async () => new Response(body, { status })) as typeof fetch
}

describe('fetchHealth', () => {
  test('200 の本文を返す', async () => {
    const body = { ok: true, db: true, release: 'abc' }
    expect(await fetchHealth(stub(JSON.stringify(body)))).toEqual(body)
  })

  test('503 でも本文を返す', async () => {
    const body = { ok: false, db: false, release: 'abc' }
    expect(await fetchHealth(stub(JSON.stringify(body), 503))).toEqual(body)
  })

  test('通信の失敗は unknown を返す', async () => {
    const failing = (async () => {
      throw new TypeError('network')
    }) as typeof fetch
    expect(await fetchHealth(failing)).toEqual(UNKNOWN)
  })

  test('JSON でない本文は unknown を返す', async () => {
    expect(await fetchHealth(stub('<html>', 403))).toEqual(UNKNOWN)
  })

  test('形が違う JSON は unknown を返す', async () => {
    expect(await fetchHealth(stub(JSON.stringify({ error: { code: 'x' } })))).toEqual(UNKNOWN)
  })

  test('相対パス /api/health を取得する', async () => {
    let url = ''
    const spy = (async (input: RequestInfo | URL) => {
      url = String(input)
      return new Response(JSON.stringify({ ok: true, db: true, release: 'r' }))
    }) as typeof fetch
    await fetchHealth(spy)
    expect(url).toBe('/api/health')
  })
})
