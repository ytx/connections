import { describe, expect, test } from 'vitest'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram } from '../test/places'
import { toDiagram } from './diagram/model'
import { diagramRows, sortRows, type ListRow } from './listRows'

const row = (over: Partial<ListRow>): ListRow => ({
  itemId: 1,
  kind: 'device',
  title: '機器',
  shown: true,
  note: null,
  warning: null,
  action: null,
  ...over,
})

describe('sortRows', () => {
  test('名前の順。数字は数として比べる（「機器 2」は「機器 10」の前）', () => {
    const rows = [row({ itemId: 1, title: '機器 10' }), row({ itemId: 2, title: '機器 2' }), row({ itemId: 3, title: 'あ' })]
    expect(sortRows(rows, 'name').map((r) => r.title)).toEqual(['あ', '機器 2', '機器 10'])
  })

  test('同じ名前は id の順（並べ替えるたびに順が変わらない）', () => {
    const rows = [row({ itemId: 9, title: 'PC' }), row({ itemId: 3, title: 'PC' }), row({ itemId: 5, title: 'PC' })]
    expect(sortRows(rows, 'name').map((r) => r.itemId)).toEqual([3, 5, 9])
    expect(sortRows(rows, 'kind').map((r) => r.itemId)).toEqual([3, 5, 9])
  })

  test('種類の順は、機器 → アダプタ → ケーブル。中は名前の順', () => {
    const rows = [
      row({ itemId: 1, kind: 'cable', title: 'A ケーブル' }),
      row({ itemId: 2, kind: 'device', title: 'モニター' }),
      row({ itemId: 3, kind: 'adapter', title: '変換' }),
      row({ itemId: 4, kind: 'device', title: 'PC' }),
    ]
    expect(sortRows(rows, 'kind').map((r) => r.itemId)).toEqual([4, 2, 3, 1])
  })

  test('渡した配列は変えない', () => {
    const rows = [row({ itemId: 2, title: 'B' }), row({ itemId: 1, title: 'A' })]
    sortRows(rows, 'name')
    expect(rows.map((r) => r.itemId)).toEqual([2, 1])
  })
})

describe('diagramRows', () => {
  // 図 1：PC（1）、モニター（2）、予備の PC（3、図 2 にだけ）、ルーター（5、どの図にも無い）。
  // ケーブル 4 は PC とモニターの間（線として描く）。ケーブル 6 はつながっていない（図 1 に箱）。
  // ケーブル 7 は、どこにもつながっていない、どの図にも無い
  const graph = graphOf({
    definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
    diagrams: [
      { id: 1, name: '全体' },
      { id: 2, name: '書斎' },
    ],
    items: [
      itemOf(),
      itemOf({ id: 2, definition_id: 2 }),
      itemOf({ id: 3, name: '予備の PC' }),
      itemOf({ id: 4, definition_id: 3, cable_length_cm: 200 }),
      itemOf({ id: 5, name: 'ルーター' }),
      itemOf({ id: 6, definition_id: 3, name: '予備のケーブル' }),
      itemOf({ id: 7, definition_id: 3, name: 'しまったケーブル' }),
    ],
    diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 0), onDiagram(6, 600, 0), onDiagram(3, 0, 0, 2)],
    connections: [
      connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
      connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    ],
  })
  const rows = () => diagramRows(graph, toDiagram(graph, 1), 1)
  const byId = (id: number) => rows().find((r) => r.itemId === id)

  test('場所の実物の全部（graph の順）。ケーブルは長さつきの名前', () => {
    expect(rows().map((r) => [r.itemId, r.kind, r.title])).toEqual([
      [1, 'device', 'メーカー PC-1 パソコン'],
      [2, 'device', 'メーカー MON-27 モニター'],
      [3, 'device', '予備の PC'],
      [4, 'cable', 'HDMI ケーブル（2 m）'],
      [5, 'device', 'ルーター'],
      [6, 'cable', '予備のケーブル（150 cm）'],
      [7, 'cable', 'しまったケーブル（150 cm）'],
    ])
  })

  test('箱がある実物は出ている（文もボタンも無い）', () => {
    expect(byId(1)).toEqual({ itemId: 1, kind: 'device', title: 'メーカー PC-1 パソコン', shown: true, note: null, warning: null, action: null })
    expect(byId(6)).toMatchObject({ shown: true, note: null, action: null })
  })

  test('線として描くケーブルは出ている（diagram_items に行が無くても）', () => {
    expect(byId(4)).toMatchObject({ shown: true, note: null, action: null })
  })

  test('ほかの図にだけある機器、どの図にも無い機器は、出ていない。文は「この図に無い」、ボタンは put', () => {
    expect(byId(3)).toMatchObject({ shown: false, note: 'この図に無い', action: 'put' })
    expect(byId(5)).toMatchObject({ shown: false, note: 'この図に無い', action: 'put' })
  })

  test('つながっていない、どの図にも無いケーブルも、載せられる', () => {
    expect(byId(7)).toMatchObject({ shown: false, note: 'この図に無い', action: 'put' })
  })

  test('線として描くケーブルで、この図に線が無いもの（両端がこの図に無い）は、出ていないが、載せるボタンは無い', () => {
    // 図 2 には、予備の PC だけ。ケーブル 4 の線は図 2 に無い
    const off = diagramRows(graph, toDiagram(graph, 2), 2).find((r) => r.itemId === 4)
    expect(off).toMatchObject({ shown: false, note: 'この図に無い', action: null })
  })

  test('種類で絞る前の中身を渡す（線を除いた中身なら、ケーブルは出ていない扱い）', () => {
    const content = toDiagram(graph, 1)
    expect(diagramRows(graph, { ...content, lines: [] }, 1).find((r) => r.itemId === 4)).toMatchObject({ shown: false })
  })

  test('警告のある線の両端の実物と、そのケーブルに「警告があります」。ほかの実物には無い', () => {
    const warned = {
      ...graph,
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 }, warning: 'gender' }),
        connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
      ],
    }
    const result = diagramRows(warned, toDiagram(warned, 1), 1)
    expect(result.filter((r) => r.warning !== null).map((r) => r.itemId)).toEqual([1, 2, 4])
    expect(result.find((r) => r.itemId === 1)?.warning).toBe('警告があります')
  })

  test('向きがぶつかる線（出力どうし）も警告', () => {
    const outs = graphOf({
      items: [itemOf({ id: 1, name: 'A' }), itemOf({ id: 2, name: 'B' }), itemOf({ id: 3, name: 'C' })],
      connections: [connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 11 } })],
    })
    expect(diagramRows(outs, toDiagram(outs, 1), 1).map((r) => r.warning)).toEqual(['警告があります', '警告があります', null])
  })

  test('実物が無ければ、空', () => {
    const empty = graphOf({ items: [] })
    expect(diagramRows(empty, toDiagram(empty, 1), 1)).toEqual([])
  })
})
