import { describe, expect, test } from 'vitest'
import { definitionName, formatCm, formatDate, genderLabel, kindLabel, matchesQuery, titleOf } from './format'
import { shapeLabel } from './portShapes'

describe('format', () => {
  test('titleOf は、空でないものを空白でつなぐ', () => {
    expect(titleOf({ maker: '', model: 'X-1', name: 'USB ハブ' })).toBe('X-1 USB ハブ')
    expect(titleOf({ maker: 'メーカー', model: 'X-1', name: 'USB ハブ' })).toBe('メーカー X-1 USB ハブ')
    expect(titleOf({ maker: ' ', model: '', name: 'ハブ' })).toBe('ハブ')
  })

  test('formatCm', () => {
    expect(formatCm(12.5)).toBe('12.5 cm')
    expect(formatCm(4)).toBe('4 cm')
    expect(formatCm(null)).toBe('—')
  })

  test('kindLabel と genderLabel', () => {
    expect(kindLabel('device')).toBe('機器')
    expect(kindLabel('cable')).toBe('ケーブル')
    expect(kindLabel('adapter')).toBe('アダプタ')
    expect(genderLabel('male')).toBe('オス')
    expect(genderLabel('female')).toBe('メス')
  })

  test('titleOf は、製品名が空なら「メーカー 型番」', () => {
    expect(titleOf({ maker: 'メーカー', model: 'X-1', name: '' })).toBe('メーカー X-1')
  })

  test('definitionName は、製品名。空（空白だけを含む）なら型番。メーカーは足さない', () => {
    expect(definitionName({ model: 'X-1', name: 'USB ハブ' })).toBe('USB ハブ')
    expect(definitionName({ model: 'X-1', name: '' })).toBe('X-1')
    expect(definitionName({ model: ' X-1 ', name: '  ' })).toBe('X-1')
  })

  test('知らない形のコードは、コードのまま', () => {
    expect(shapeLabel('usb-z')).toBe('usb-z')
  })

  test('formatDate は 年/月/日', () => {
    expect(formatDate('2026-01-01T12:00:00Z')).toBe('2026/01/01')
    expect(formatDate('2026-11-09T12:00:00Z')).toBe('2026/11/09')
  })
})

describe('matchesQuery（「足す」の絞り込み）', () => {
  const hub = { kind: 'device' as const, maker: 'メーカー', model: 'X-1', name: 'USB ハブ' }
  test('種類の名前、メーカー、型番、製品名のどれにでも当たる。大文字と小文字を区別しない', () => {
    expect(matchesQuery(hub, '機器')).toBe(true)
    expect(matchesQuery(hub, 'メーカー')).toBe(true)
    expect(matchesQuery(hub, 'x-1')).toBe(true)
    expect(matchesQuery(hub, 'usb')).toBe(true)
    expect(matchesQuery(hub, 'ケーブル')).toBe(false)
  })
  test('空白で区切った語は、すべてに当たるものだけ。空や空白だけなら、すべて当たる', () => {
    expect(matchesQuery(hub, '  usb   ハブ ')).toBe(true)
    expect(matchesQuery(hub, 'usb ケーブル')).toBe(false)
    expect(matchesQuery(hub, '')).toBe(true)
    expect(matchesQuery(hub, '   ')).toBe(true)
  })
  test('「汎用」の語は、題名に「（汎用）」と出る定義（汎用の定義から取り込んだもの）だけに当たる', () => {
    const generic = { ...hub, source: { id: 9, version: 1, latest_version: 1, has_update: false, generic: true } }
    const shared = { ...hub, source: { id: 8, version: 1, latest_version: 1, has_update: false, generic: false } }
    expect(matchesQuery(generic, '汎用')).toBe(true)
    expect(matchesQuery(generic, 'usb 汎用')).toBe(true)
    expect(matchesQuery(shared, '汎用')).toBe(false)
    expect(matchesQuery({ ...hub, source: null }, '汎用')).toBe(false)
    expect(matchesQuery(hub, '汎用')).toBe(false)
  })
})
