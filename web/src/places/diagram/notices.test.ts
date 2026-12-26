import { describe, expect, test } from 'vitest'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import type { ConnectResult } from '../types'
import { connectNotices, GENDER_NOTICE } from './notices'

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
    expect(connectNotices(result({ connections: [c] }), { a: c.a, b: c.b }, graph)).toEqual([
      '出力どうしがつながっています。つないだままにできます',
    ])
  })

  test('向きの知らせは、形に合った言葉で。HDMI の入力どうしは「入力どうし」、USB の出力どうしは「ホストどうし」', () => {
    const usbOut = {
      ...graphDefinitionOf({ id: 7 }),
      ports: [
        { id: 71, port_key: '7100000000000000', label: '', shape: 'usb-a', gender: 'female', standard: '', direction: 'out' as const },
        { id: 72, port_key: '7200000000000000', label: '', shape: 'usb-c', gender: 'female', standard: '', direction: 'out' as const },
      ],
    }
    const g = graphOf({
      definitions: [monitorDefinition(), usbOut],
      items: [itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 5, definition_id: 2 }), itemOf({ id: 8, definition_id: 7 }), itemOf({ id: 9, definition_id: 7 })],
    })
    const hdmi = connectionOf({ a: { item_id: 2, port_id: 21 }, b: { item_id: 5, port_id: 21 } })
    expect(connectNotices(result({ connections: [hdmi] }), { a: hdmi.a, b: hdmi.b }, g)).toEqual([
      '入力どうしがつながっています。つないだままにできます',
    ])
    const usb = connectionOf({ a: { item_id: 8, port_id: 71 }, b: { item_id: 9, port_id: 72 } })
    expect(connectNotices(result({ connections: [usb] }), { a: usb.a, b: usb.b }, g)).toEqual([
      'ホストどうしがつながっています。つないだままにできます',
    ])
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
