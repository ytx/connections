import { describe, expect, test } from 'vitest'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../test/places'
import type { Connection, GraphDefinition, Item } from './types'
import { itemLinks } from './links'

// 実物 1 と 3 は PC（11 HDMI 出力、12 LAN）、2 はモニター（21 HDMI 入力、22 USB-C）、
// 4 と 5 は HDMI ケーブル（31 端 1、32 端 2。150 cm）
const conn = (id: number, a: [number, number], b: [number, number], warning: Connection['warning'] = null) =>
  connectionOf({ id, a: { item_id: a[0], port_id: a[1] }, b: { item_id: b[0], port_id: b[1] }, warning })

const items = [itemOf(), itemOf({ id: 2, definition_id: 2, name: 'モニター' }), itemOf({ id: 3, name: '予備の PC' }), itemOf({ id: 4, definition_id: 3 }), itemOf({ id: 5, definition_id: 3 })]
const graphWith = (connections: Connection[], over: { items?: Item[]; definitions?: GraphDefinition[] } = {}) =>
  graphOf({ definitions: over.definitions ?? [graphDefinitionOf(), monitorDefinition(), cableDefinition()], items: over.items ?? items, connections })

describe('itemLinks', () => {
  test('直接の線：端子、相手の実物と端子。ケーブルは null。空きを数える', () => {
    const g = graphWith([conn(3, [3, 12], [2, 22])])
    expect(itemLinks(g, 2)).toEqual({
      links: [{ key: 'c3', portId: 22, portLabel: 'USB-C', other: { itemId: 3, title: '予備の PC', portLabel: 'LAN' }, cable: null, warnings: [] }],
      free: 1,
    })
  })

  test('ケーブルの線：ケーブルの名前（長さつき）が入る。並びは定義の端子の順', () => {
    // モニターの USB-C（22）の線を先に作っても、並びは 21、22 の順
    const g = graphWith([conn(3, [3, 12], [2, 22]), conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])])
    const { links, free } = itemLinks(g, 2)
    expect(free).toBe(0)
    expect(links.map((l) => l.portLabel)).toEqual(['HDMI 入力', 'USB-C'])
    expect(links[0]).toEqual({
      key: 'k4',
      portId: 21,
      portLabel: 'HDMI 入力',
      other: { itemId: 1, title: 'メーカー PC-1 パソコン', portLabel: 'HDMI 出力' },
      cable: { itemId: 4, label: 'HDMI ケーブル（150 cm）' },
      warnings: [],
    })
    // 相手の側から見ても、同じ線
    expect(itemLinks(g, 1).links[0]).toMatchObject({ key: 'k4', portLabel: 'HDMI 出力', other: { itemId: 2, portLabel: 'HDMI 入力' } })
  })

  test('同じ実物の 2 つの端子をケーブルでつないだ線は、2 行になる（どちらも同じ線）', () => {
    const g = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [1, 12])])
    const { links, free } = itemLinks(g, 1)
    expect(free).toBe(0)
    expect(links).toHaveLength(2)
    expect(links.map((l) => [l.key, l.portLabel, l.other.portLabel])).toEqual([
      ['k4', 'HDMI 出力', 'LAN'],
      ['k4', 'LAN', 'HDMI 出力'],
    ])
    expect(links.every((l) => l.other.itemId === 1)).toBe(true)
  })

  test('線にまとめたケーブルそのもの：ケーブルの 2 つの端子ごとに 1 行（相手は線の端の機器）。key はその線、cable は null、警告はその線の警告', () => {
    const g = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21], 'gender')])
    expect(itemLinks(g, 4)).toEqual({
      links: [
        {
          key: 'k4',
          portId: 31,
          portLabel: '端 1',
          other: { itemId: 1, title: 'メーカー PC-1 パソコン', portLabel: 'HDMI 出力' },
          cable: null,
          warnings: ['オスとメスの組み合わせが合いません'],
        },
        {
          key: 'k4',
          portId: 32,
          portLabel: '端 2',
          other: { itemId: 2, title: 'モニター', portLabel: 'HDMI 入力' },
          cable: null,
          warnings: ['オスとメスの組み合わせが合いません'],
        },
      ],
      free: 0,
    })
  })

  test('片側だけつながったケーブルの箱：ケーブルの側から見た、相手の実物', () => {
    const g = graphWith([conn(1, [1, 11], [5, 31])])
    expect(itemLinks(g, 5)).toEqual({
      links: [{ key: 'c1', portId: 31, portLabel: '端 1', other: { itemId: 1, title: 'メーカー PC-1 パソコン', portLabel: 'HDMI 出力' }, cable: null, warnings: [] }],
      free: 1,
    })
  })

  test('何もつながっていない実物：links は空、free は端子の数', () => {
    expect(itemLinks(graphWith([]), 3)).toEqual({ links: [], free: 2 })
  })

  test('警告つきの線：warningTexts の文', () => {
    // 出力どうし、形も合わない
    const g = graphWith([conn(1, [1, 11], [3, 11], 'shape')])
    expect(itemLinks(g, 1).links[0].warnings).toEqual(['端子の形が合いません', '出力どうしをつないでいます'])
  })

  test('名前の無い端子は、箱と同じ作り方の名前', () => {
    const def = graphDefinitionOf({
      id: 9,
      ports: [
        { ...graphDefinitionOf().ports[0], id: 91, label: '', direction: 'none' },
        { ...graphDefinitionOf().ports[0], id: 92, label: '', direction: 'none' },
      ],
    })
    const g = graphWith([connectionOf({ id: 1, a: { item_id: 9, port_id: 92 }, b: { item_id: 2, port_id: 21 } })], {
      items: [itemOf({ id: 9, definition_id: 9 }), itemOf({ id: 2, definition_id: 2 })],
      definitions: [def, monitorDefinition()],
    })
    expect(itemLinks(g, 9).links.map((l) => l.portLabel)).toEqual(['HDMI 2'])
    expect(itemLinks(g, 2).links[0].other.portLabel).toBe('HDMI 2')
  })
})
