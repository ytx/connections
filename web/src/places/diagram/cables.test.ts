import { describe, expect, test } from 'vitest'
import { summaryOf } from '../../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { cableDefinitions, freeCables } from './cables'

// 定義 4 は、ポートが 3 個のケーブル
const threePortCable = () =>
  graphDefinitionOf({
    id: 4,
    kind: 'cable',
    name: '3 又のケーブル',
    ports: [
      { ...cableDefinition().ports[0], id: 41 },
      { ...cableDefinition().ports[1], id: 42 },
      { ...cableDefinition().ports[1], id: 43 },
    ],
  })

describe('freeCables', () => {
  test('2 ポートで、どこにもつながっていないケーブルだけ。片方がつながったもの、3 ポート、機器は入らない', () => {
    const graph = graphOf({
      definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition(), threePortCable()],
      items: [
        itemOf(),
        itemOf({ id: 2, definition_id: 2 }),
        itemOf({ id: 3, definition_id: 3 }), // 空いている
        itemOf({ id: 4, definition_id: 3 }), // 片方がつながっている
        itemOf({ id: 5, definition_id: 4 }), // 3 ポート
        itemOf({ id: 6, definition_id: 3, name: '予備' }), // 空いている
      ],
      connections: [connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 32 } })],
    })
    expect(freeCables(graph).map((i) => i.id)).toEqual([3, 6])
  })

  test('b の側でつながっているケーブルも入らない', () => {
    const graph = graphOf({
      definitions: [graphDefinitionOf(), cableDefinition()],
      items: [itemOf(), itemOf({ id: 3, definition_id: 3 })],
      connections: [connectionOf({ id: 1, a: { item_id: 3, port_id: 31 }, b: { item_id: 1, port_id: 11 } })],
    })
    expect(freeCables(graph)).toEqual([])
  })
})

describe('cableDefinitions', () => {
  test('種類がケーブルで、ポートが 2 個のものだけ', () => {
    const mine = [
      summaryOf({ id: 1, kind: 'cable', port_count: 2 }),
      summaryOf({ id: 2, kind: 'cable', port_count: 3 }),
      summaryOf({ id: 3, kind: 'device', port_count: 2 }),
      summaryOf({ id: 4, kind: 'adapter', port_count: 2 }),
      summaryOf({ id: 5, kind: 'cable', port_count: 2 }),
    ]
    expect(cableDefinitions(mine).map((d) => d.id)).toEqual([1, 5])
  })
})
