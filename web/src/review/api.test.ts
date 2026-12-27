import { describe, expect, test } from 'vitest'
import { json, stubApi } from '../test/definitions'
import { listAllPending } from './api'

const row = (id: number) => ({
  id,
  kind: 'device',
  maker: '',
  model: '',
  name: `定義 ${id}`,
  purchase_url: null,
  manual_url: null,
  memo: '',
  width_cm: null,
  depth_cm: null,
  height_cm: null,
  cable_length_cm: null,
  ports: [],
  publish: { state: 'pending', reason: null, decided_by: null, decided_at: null, requested_at: null },
  content_hash: '0'.repeat(64),
})

describe('listAllPending', () => {
  test('確認待ちを古い順に集める。200 件で止める（その先のページは読まない）', async () => {
    const handlers: Parameters<typeof stubApi>[0] = {}
    for (let page = 1; page <= 25; page++) {
      handlers[`GET /api/review/definitions?state=pending&page=${page}`] = () =>
        json({
          definitions: Array.from({ length: 20 }, (_, i) => row((page - 1) * 20 + i + 1)),
          counts: { pending: 500, held: 0, rejected: 0, published: 0 },
          page,
          page_size: 20,
        })
    }
    const calls = stubApi(handlers)
    const ids = await listAllPending()
    expect(ids).toHaveLength(200)
    expect(ids[0]).toBe(1)
    expect(ids[199]).toBe(200)
    expect(calls).toHaveLength(10)
  })
})
