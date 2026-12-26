import { describe, expect, test } from 'vitest'
import { Detail, Summary } from './types'

const port = { port_key: '0123456789abcdef', label: 'HDMI 1', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.1', direction: 'out' }

// Task 3 の応答の形
const summary = {
  id: 1,
  kind: 'device',
  maker: 'メーカー',
  model: 'X-1',
  name: 'USB ハブ',
  port_count: 2,
  version: 1,
  updated_at: '2026-01-01T00:00:00Z',
  import_count: 0,
  mine: true,
  generic: false,
  hidden: false,
  source: null,
  my_copy_ids: [],
}

const detail = {
  id: 1,
  kind: 'device',
  maker: 'メーカー',
  model: 'X-1',
  name: 'USB ハブ',
  version: 3,
  updated_at: '2026-01-01T00:00:00Z',
  import_count: 2,
  mine: true,
  generic: false,
  hidden: false,
  source: null,
  my_copy_ids: [],
  purchase_url: 'https://connections.example.com/buy',
  manual_url: null,
  memo: '机の下\n左側',
  width_cm: 12.5,
  depth_cm: 4,
  height_cm: null,
  cable_length_cm: null,
  ports: [port],
  copies: [{ id: 9, version: 1, port_count: 1, updated_at: '2026-01-02T00:00:00Z' }],
  item_count: 3,
}

const source = { id: 7, version: 1, latest_version: 2, has_update: true, generic: false }

describe('types', () => {
  test('Summary は、source が null でも、オブジェクトでも通る', () => {
    expect(Summary.safeParse(summary).success).toBe(true)
    expect(Summary.safeParse({ ...summary, source, mine: false, my_copy_ids: [3, 4] }).success).toBe(true)
  })

  test('generic は、Summary にも Detail にも必須の真偽', () => {
    expect(Summary.safeParse({ ...summary, generic: true, mine: false }).success).toBe(true)
    expect(Detail.safeParse({ ...detail, generic: true, mine: false }).success).toBe(true)
    const { generic: _s, ...summaryWithout } = summary
    const { generic: _d, ...detailWithout } = detail
    expect(Summary.safeParse(summaryWithout).success).toBe(false)
    expect(Detail.safeParse(detailWithout).success).toBe(false)
    expect(Summary.safeParse({ ...summary, generic: 'yes' }).success).toBe(false)
  })

  test('Detail の item_count は、数か null。キーは必須', () => {
    expect(Detail.safeParse({ ...detail, item_count: null }).success).toBe(true)
    expect(Detail.safeParse({ ...detail, item_count: 1.5 }).success).toBe(false)
    const { item_count: _, ...without } = detail
    expect(Detail.safeParse(without).success).toBe(false)
  })

  test('source の generic（取り込み元が汎用の定義か）は、必須の真偽', () => {
    expect(Summary.safeParse({ ...summary, source: { ...source, generic: true } }).success).toBe(true)
    expect(Detail.safeParse({ ...detail, source: { ...source, generic: true } }).success).toBe(true)
    const { generic: _, ...sourceWithout } = source
    expect(Summary.safeParse({ ...summary, source: sourceWithout }).success).toBe(false)
    expect(Detail.safeParse({ ...detail, source: sourceWithout }).success).toBe(false)
    expect(Summary.safeParse({ ...summary, source: { ...source, generic: 1 } }).success).toBe(false)
  })

  test('Detail は、source が null でも、オブジェクトでも通る', () => {
    expect(Detail.safeParse(detail).success).toBe(true)
    const r = Detail.safeParse({ ...detail, source })
    expect(r.success).toBe(true)
    expect(r.data?.source?.has_update).toBe(true)
  })

  test('ports が無い、version が文字列、種類が一覧に無い → 通らない', () => {
    const { ports: _ports, ...noPorts } = detail
    expect(Detail.safeParse(noPorts).success).toBe(false)
    expect(Detail.safeParse({ ...detail, version: '3' }).success).toBe(false)
    expect(Summary.safeParse({ ...summary, version: '1' }).success).toBe(false)
    expect(Summary.safeParse({ ...summary, kind: 'robot' }).success).toBe(false)
  })

  test('ポートの向きは必須。none、in、out のほかは通らない', () => {
    for (const direction of ['none', 'in', 'out']) {
      expect(Detail.safeParse({ ...detail, ports: [{ ...port, direction }] }).success).toBe(true)
    }
    const { direction: _d, ...noDirection } = port
    expect(Detail.safeParse({ ...detail, ports: [noDirection] }).success).toBe(false)
    expect(Detail.safeParse({ ...detail, ports: [{ ...port, direction: 'both' }] }).success).toBe(false)
    expect(Detail.safeParse({ ...detail, ports: [{ ...port, direction: null }] }).success).toBe(false)
  })
})
