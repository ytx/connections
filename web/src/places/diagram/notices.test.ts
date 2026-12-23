import { describe, expect, test } from 'vitest'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import type { ConnectResult } from '../types'
import { connectNotices, DIRECTION_NOTICE, GENDER_NOTICE } from './notices'

const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3 }), itemOf({ id: 4, definition_id: 3 })],
})
const result = (over: Partial<ConnectResult>): ConnectResult => ({ connections: [], item: null, definition: null, ...over })

describe('connectNotices', () => {
  test('警告なし、向きも合う → 何も出さない', () => {
    const r = result({ connections: [connectionOf()] })
    expect(connectNotices(r, { a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 } }, graph)).toEqual([])
  })

  test('形の警告 → 両端のポートの形の表示名つき', () => {
    const c = connectionOf({ a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' })
    expect(connectNotices(result({ connections: [c] }), { a: c.a, b: c.b }, graph)).toEqual([
      '形が合っていません（LAN（RJ45） と USB-C）。つないだままにできます',
    ])
  })

  test('オスとメスの警告', () => {
    const c = connectionOf({ warning: 'gender' })
    expect(connectNotices(result({ connections: [c] }), { a: c.a, b: c.b }, graph)).toEqual([GENDER_NOTICE])
    expect(GENDER_NOTICE).toBe('オスとメスの組み合わせが合っていません。つないだままにできます')
  })

  test('出力と出力 → 向きの知らせ（画面の判定）', () => {
    const c = connectionOf({ a: { item_id: 1, port_id: 11 }, b: { item_id: 3, port_id: 11 } })
    expect(connectNotices(result({ connections: [c] }), { a: c.a, b: c.b }, graph)).toEqual([DIRECTION_NOTICE])
    expect(DIRECTION_NOTICE).toBe('出力と出力（または、入力と入力）がつながっています。つないだままにできます')
  })

  test('ケーブルをはさむ：2 つ目の結線の警告も出す。新しく作ったケーブルの定義のポートも探す', () => {
    const def = { ...cableDefinition(), id: 9, ports: [{ ...cableDefinition().ports[0], id: 91 }, { ...cableDefinition().ports[1], id: 92, shape: 'usb-c' }] }
    const r = result({
      connections: [
        connectionOf({ id: 5, a: { item_id: 1, port_id: 11 }, b: { item_id: 20, port_id: 91 } }),
        connectionOf({ id: 6, a: { item_id: 20, port_id: 92 }, b: { item_id: 2, port_id: 21 }, warning: 'shape' }),
      ],
      item: itemOf({ id: 20, definition_id: 9 }),
      definition: def,
    })
    expect(connectNotices(r, { a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 } }, graph)).toEqual([
      '形が合っていません（USB-C と HDMI）。つないだままにできます',
    ])
  })
})
