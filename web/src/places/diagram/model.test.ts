import { describe, expect, test } from 'vitest'
import {
  cableDefinition,
  connectionOf,
  graphDefinitionOf,
  graphOf,
  itemOf,
  monitorDefinition,
  onDiagram,
} from '../../test/places'
import type { Connection, Graph } from '../types'
import { handleId, itemIdOfNode, layoutPositions, narrow, nodeId, offDiagram, selectionKey, toDiagram as toDiagramOn } from './model'

// これまでのテストは、すべての実物が「全体」（id 1）に載っている図で確かめる
const toDiagram = (graph: Graph) => toDiagramOn(graph, 1)

// 実物 1 と 3 は PC（11 HDMI 出力 out、12 LAN none）、2 はモニター（21 HDMI 入力 in、22 USB-C none）、
// 4 と 5 は HDMI ケーブル（31、32。どちらも none、150 cm）
const pc1 = itemOf()
const monitor = itemOf({ id: 2, definition_id: 2 })
const pc3 = itemOf({ id: 3 })
const cable4 = itemOf({ id: 4, definition_id: 3 })
const cable5 = itemOf({ id: 5, definition_id: 3 })

const conn = (id: number, a: [number, number], b: [number, number], warning: Connection['warning'] = null) =>
  connectionOf({ id, a: { item_id: a[0], port_id: a[1] }, b: { item_id: b[0], port_id: b[1] }, warning })

function graphWith(connections: Connection[], items = [pc1, monitor, pc3, cable4], over: Partial<Graph> = {}): Graph {
  return graphOf({
    definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
    items,
    connections,
    ...over,
  })
}

describe('toDiagram の向きの警告', () => {
  test('出力と出力を直接つなぐ → directionWarning は「出力」', () => {
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [3, 11])]))
    expect(lines).toHaveLength(1)
    expect(lines[0].directionWarning).toBe('出力')
  })

  test('出力と出力を、2 ポートのケーブルでつなぐ → directionWarning', () => {
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [3, 11])]))
    expect(lines).toHaveLength(1)
    expect(lines[0].directionWarning).toBe('出力')
  })

  test('入力と入力は「入力」', () => {
    const monitor2 = itemOf({ id: 6, definition_id: 2 })
    const { lines } = toDiagram(graphWith([conn(1, [2, 21], [6, 21])], [pc1, monitor, monitor2]))
    expect(lines[0].directionWarning).toBe('入力')
  })

  test('USB の出力どうしは「ホスト」。USB の出力と HDMI の出力は「出力」', () => {
    const usbOut = graphDefinitionOf({
      id: 7,
      ports: [
        { id: 71, port_key: '7100000000000000', label: '', shape: 'usb-a', gender: 'female', standard: '', direction: 'out' },
        { id: 72, port_key: '7200000000000000', label: '', shape: 'usb-c', gender: 'female', standard: '', direction: 'out' },
      ],
    })
    const a = itemOf({ id: 8, definition_id: 7 })
    const b = itemOf({ id: 9, definition_id: 7 })
    const graph = graphWith([conn(1, [8, 71], [9, 72]), conn(2, [8, 72], [1, 11])], [pc1, a, b], {
      definitions: [graphDefinitionOf(), usbOut],
    })
    expect(toDiagram(graph).lines.map((l) => l.directionWarning)).toEqual(['ホスト', '出力'])
  })

  test('出力と入力、出力と指定なし → null', () => {
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [2, 21]), conn(2, [3, 11], [2, 22])]))
    expect(lines.map((l) => l.directionWarning)).toEqual([null, null])
  })

  test('片方だけつながったケーブル（箱のまま）の線 → null', () => {
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [4, 31])]))
    expect(lines[0].directionWarning).toBeNull()
  })
})

describe('toDiagram の箱と線', () => {
  test('機器 2 台を直接つなぐ → 箱 2、線 1（cableItemId は null）', () => {
    const { boxes, lines } = toDiagram(graphWith([conn(7, [1, 11], [2, 21])], [pc1, monitor]))
    expect(boxes.map((b) => b.itemId)).toEqual([1, 2])
    expect(lines).toEqual([
      {
        key: 'c7',
        from: { item_id: 1, port_id: 11 },
        to: { item_id: 2, port_id: 21 },
        cableItemId: null,
        connectionIds: [7],
        label: '',
        warning: null,
        directionWarning: null,
        families: ['video'],
        shift: 0,
      },
    ])
  })

  test('機器 2 台を 2 ポートのケーブルでつなぐ → 箱 2、線 1（cableItemId あり、connectionIds 2 つ、ラベルあり）', () => {
    const { boxes, lines } = toDiagram(
      graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])], [pc1, monitor, cable4]),
    )
    expect(boxes.map((b) => b.itemId)).toEqual([1, 2])
    expect(lines).toEqual([
      {
        key: 'k4',
        from: { item_id: 1, port_id: 11 },
        to: { item_id: 2, port_id: 21 },
        cableItemId: 4,
        connectionIds: [1, 2],
        label: 'HDMI ケーブル（150 cm）',
        warning: null,
        directionWarning: null,
        families: ['video'],
        shift: 0,
      },
    ])
  })

  test('ケーブルの線の向きは、ケーブルのポートの並びの順（結線の a と b の向きによらない）', () => {
    // 1 つ目のポート（31）に モニター、2 つ目（32）に PC。結線の a がケーブルの側
    const { lines } = toDiagram(
      graphWith([conn(1, [4, 32], [1, 11]), conn(2, [4, 31], [2, 21])], [pc1, monitor, cable4]),
    )
    expect(lines[0].from).toEqual({ item_id: 2, port_id: 21 })
    expect(lines[0].to).toEqual({ item_id: 1, port_id: 11 })
    expect(lines[0].connectionIds).toEqual([2, 1])
  })

  test('片方だけつながったケーブル → 箱 3、線 1', () => {
    const { boxes, lines } = toDiagram(graphWith([conn(1, [1, 11], [4, 31])], [pc1, monitor, cable4]))
    expect(boxes.map((b) => b.itemId)).toEqual([1, 2, 4])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ cableItemId: null, connectionIds: [1], label: '' })
  })

  test('3 ポートのケーブル（分岐）→ 箱として残る', () => {
    const splitter = graphDefinitionOf({
      id: 5,
      kind: 'cable',
      name: '分岐ケーブル',
      ports: [
        { ...cableDefinition().ports[0], id: 51 },
        { ...cableDefinition().ports[0], id: 52 },
        { ...cableDefinition().ports[0], id: 53 },
      ],
    })
    const s = itemOf({ id: 9, definition_id: 5 })
    const graph = graphOf({
      definitions: [graphDefinitionOf(), monitorDefinition(), splitter],
      items: [pc1, monitor, pc3, s],
      connections: [conn(1, [1, 11], [9, 51]), conn(2, [9, 52], [2, 21]), conn(3, [9, 53], [3, 11])],
    })
    const { boxes, lines } = toDiagram(graph)
    expect(boxes.map((b) => b.itemId)).toEqual([1, 2, 3, 9])
    expect(lines.map((l) => l.cableItemId)).toEqual([null, null, null])
  })

  test('ケーブルどうしをつないだ 2 本は、どちらも箱のまま（端が箱にならないため）', () => {
    const { boxes, lines } = toDiagram(
      graphWith(
        [conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [5, 31]), conn(3, [5, 32], [2, 21])],
        [pc1, monitor, cable4, cable5],
      ),
    )
    expect(boxes.map((b) => b.itemId)).toEqual([1, 2, 4, 5])
    expect(lines.map((l) => l.key)).toEqual(['c1', 'c2', 'c3'])
  })

  test('ケーブルの片方の結線に warning → 線に warning', () => {
    const { lines } = toDiagram(
      graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 22], 'shape')], [pc1, monitor, cable4]),
    )
    expect(lines[0].warning).toBe('shape')
  })

  test('直接の結線の warning は、そのまま', () => {
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [2, 21], 'gender')], [pc1, monitor]))
    expect(lines[0].warning).toBe('gender')
  })

  test('箱の中身：題名、種類、位置、ポート。connectionId は、つながっているポートにだけ入る', () => {
    const named = { ...pc1, name: '書斎の PC' }
    const { boxes } = toDiagram(graphWith([conn(5, [1, 11], [2, 21])], [named, monitor]))
    expect(boxes[0]).toEqual({
      itemId: 1,
      title: '書斎の PC',
      kind: 'device',
      x: 0,
      y: 0,
      ports: [
        { portId: 11, label: 'HDMI 出力', named: true, shape: 'hdmi', gender: 'female', direction: 'out', connectionId: 5 },
        { portId: 12, label: 'LAN', named: true, shape: 'rj45', gender: 'female', direction: 'none', connectionId: null },
      ],
    })
    expect(boxes[1]).toMatchObject({ title: 'メーカー MON-27 モニター', x: 300, y: 0 })
    expect(boxes[1].ports.map((p) => p.connectionId)).toEqual([5, null])
  })

  test('箱の端子の label は、名前の無いポートなら、形と向きから作った名前（同じ定義の中で番号）', () => {
    const noNames = graphDefinitionOf({
      ports: [
        { id: 11, port_key: '1100000000000000', label: '', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' },
        { id: 12, port_key: '1200000000000000', label: '', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' },
        { id: 13, port_key: '1300000000000000', label: '', shape: 'usb-a', gender: 'female', standard: '', direction: 'out' },
        { id: 14, port_key: '1400000000000000', label: '背面 LAN', shape: 'rj45', gender: 'female', standard: '', direction: 'none' },
      ],
    })
    const { boxes } = toDiagram(graphOf({ definitions: [noNames], items: [pc1] }))
    expect(boxes[0].ports.map((p) => p.label)).toEqual(['HDMI 入力 1', 'HDMI 入力 2', 'USB-A ホスト', '背面 LAN'])
    // 名前を作ったポートか（元の名前が空なら false）
    expect(boxes[0].ports.map((p) => p.named)).toEqual([false, false, false, true])
  })

  test('実物が 0 個 → 箱も線も無い', () => {
    expect(toDiagram(graphOf({ items: [], definitions: [] }))).toEqual({ boxes: [], lines: [], stubs: [] })
  })

  test('定義の無い実物 → 投げる', () => {
    const graph = graphOf({ definitions: [graphDefinitionOf()] })
    expect(() => toDiagram(graph)).toThrow()
  })

  test('端の実物が見つからない結線 → 投げる', () => {
    expect(() => toDiagram(graphWith([conn(1, [1, 11], [99, 21])], [pc1, monitor]))).toThrow()
  })

  test('端のポートが定義に無い結線 → 投げる', () => {
    expect(() => toDiagram(graphWith([conn(1, [1, 11], [2, 99])], [pc1, monitor]))).toThrow()
  })
})

// 図が 2 枚（1「全体」、2「書斎」）。どの図に載っているかは diagram_items で決める
const twoDiagrams = [
  { id: 1, name: '全体' },
  { id: 2, name: '書斎' },
]

describe('toDiagram と、図ごとの載り方', () => {
  test('箱の位置は、図ごとの位置（diagram_items）。載っていない実物は、箱にも線にもならない', () => {
    const graph = graphWith([conn(1, [1, 11], [2, 21])], [pc1, monitor, pc3], {
      diagrams: twoDiagrams,
      diagram_items: [onDiagram(1, 10, 20), onDiagram(2, 300, 0), onDiagram(3, 0, 200), onDiagram(1, -50, 70, 2)],
    })
    const one = toDiagramOn(graph, 1)
    expect(one.boxes.map((b) => [b.itemId, b.x, b.y])).toEqual([
      [1, 10, 20],
      [2, 300, 0],
      [3, 0, 200],
    ])
    expect(one.lines.map((l) => l.key)).toEqual(['c1'])
    const two = toDiagramOn(graph, 2)
    expect(two.boxes.map((b) => [b.itemId, b.x, b.y])).toEqual([[1, -50, 70]])
    expect(two.lines).toEqual([])
    // 3（PC）は図 2 に無く、線も無いので、印も無い
    expect(two.stubs.map((s) => s.itemId)).toEqual([1])
  })

  test('同じ線が、両端の載っている 2 枚の図に出る（ケーブルの線も）', () => {
    const graph = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])], [pc1, monitor, cable4], {
      diagrams: twoDiagrams,
      // ケーブル 4 は、どちらの図にも行が無い（両端が載っていれば、線になる）
      diagram_items: [onDiagram(1), onDiagram(2, 300), onDiagram(1, 0, 0, 2), onDiagram(2, 0, 400, 2)],
    })
    for (const id of [1, 2]) {
      const { boxes, lines, stubs } = toDiagramOn(graph, id)
      expect(boxes.map((b) => b.itemId)).toEqual([1, 2])
      expect(lines.map((l) => [l.key, l.cableItemId])).toEqual([['k4', 4]])
      expect(stubs).toEqual([])
    }
  })

  test('片方だけ載っている → 線は無く、載っている側の端子に相手の印（相手は、ケーブルの先の箱）', () => {
    const graph = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])], [pc1, monitor, cable4], {
      diagrams: twoDiagrams,
      diagram_items: [onDiagram(1), onDiagram(2, 300), onDiagram(4, 150), onDiagram(1, 0, 0, 2)],
    })
    const { boxes, lines, stubs } = toDiagramOn(graph, 2)
    expect(boxes.map((b) => b.itemId)).toEqual([1])
    expect(lines).toEqual([])
    expect(stubs).toEqual([
      { key: 's1-11', itemId: 1, portId: 11, other: { itemId: 2, title: 'メーカー MON-27 モニター', diagramIds: [1] }, families: ['video'] },
    ])
    // 箱の端子は、つながっているまま（相手が図に無くても、空きではない）
    expect(boxes[0].ports[0].connectionId).toBe(1)
  })

  test('どちらも載っていない線は出ない。ケーブルの行だけがあっても、箱にも線にもならない', () => {
    const graph = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])], [pc1, monitor, cable4], {
      diagrams: twoDiagrams,
      diagram_items: [onDiagram(1), onDiagram(2, 300), onDiagram(4, 150, 0, 2)],
    })
    expect(toDiagramOn(graph, 2)).toEqual({ boxes: [], lines: [], stubs: [] })
  })

  test('箱として描くケーブル（片方だけつながっている）の行が無い図では、つながった箱の端子に、ケーブルが相手の印', () => {
    const graph = graphWith([conn(1, [1, 11], [4, 31])], [pc1, monitor, cable4], {
      diagrams: twoDiagrams,
      diagram_items: [onDiagram(1), onDiagram(4, 150), onDiagram(1, 0, 0, 2)],
    })
    const two = toDiagramOn(graph, 2)
    expect(two.boxes.map((b) => b.itemId)).toEqual([1])
    expect(two.stubs).toEqual([
      { key: 's1-11', itemId: 1, portId: 11, other: { itemId: 4, title: 'HDMI ケーブル', diagramIds: [1] }, families: ['video'] },
    ])
    // ケーブルの行がある図 1 では、箱と線
    const one = toDiagramOn(graph, 1)
    expect(one.boxes.map((b) => b.itemId)).toEqual([1, 4])
    expect(one.lines.map((l) => l.key)).toEqual(['c1'])
    expect(one.stubs).toEqual([])
  })

  test('相手がどの図にも無ければ、印の diagramIds は空。相手が複数の図にあれば、id の順にすべて', () => {
    const graph = graphWith([conn(1, [1, 11], [2, 21]), conn(2, [1, 12], [3, 12])], [pc1, monitor, pc3], {
      diagrams: [...twoDiagrams, { id: 3, name: '居間' }],
      diagram_items: [onDiagram(1), onDiagram(3, 0, 0, 1), onDiagram(1, 0, 0, 2), onDiagram(3, 0, 0, 3)],
    })
    const { stubs } = toDiagramOn(graph, 2)
    expect(stubs.map((s) => [s.key, s.other.itemId, s.other.diagramIds])).toEqual([
      ['s1-11', 2, []],
      ['s1-12', 3, [1, 3]],
    ])
  })

  test('同じ実物のポートどうしを、ケーブルでつないだ線は、その実物が載っていれば線', () => {
    const graph = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [1, 12])], [pc1, cable4], {
      diagram_items: [onDiagram(1)],
    })
    const { lines, stubs } = toDiagramOn(graph, 1)
    expect(lines.map((l) => l.key)).toEqual(['k4'])
    expect(stubs).toEqual([])
  })
})

describe('線の仲間（種類で絞る）', () => {
  test('両端が同じ仲間の直接の結線 → その仲間 1 つ', () => {
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [2, 21]), conn(2, [1, 12], [3, 12])], [pc1, monitor, pc3]))
    expect(lines.map((l) => l.families)).toEqual([['video'], ['network']])
  })

  test('両端で仲間が違う線は、両方の仲間に入る（FAMILIES の順）', () => {
    // PC の HDMI 出力 と、モニターの USB-C
    const { lines } = toDiagram(graphWith([conn(1, [1, 11], [2, 22])], [pc1, monitor]))
    expect(lines[0].families).toEqual(['usb', 'video'])
  })

  test('ケーブルをはさんだ線は、相手の箱の端子で決める（ケーブルの端子の形によらない）', () => {
    // ケーブルの端子は AC（電源）の形。両端の箱の端子は HDMI
    const acCable = graphDefinitionOf({
      ...cableDefinition(),
      ports: cableDefinition().ports.map((p) => ({ ...p, shape: 'ac' })),
    })
    const graph = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])], [pc1, monitor, cable4], {
      definitions: [graphDefinitionOf(), monitorDefinition(), acCable],
    })
    const { lines } = toDiagram(graph)
    expect(lines.map((l) => [l.key, l.families])).toEqual([['k4', ['video']]])
  })

  test('片方だけつながったケーブル（箱）との線は、機器の端子とケーブルの端子で決める', () => {
    const acCable = graphDefinitionOf({ ...cableDefinition(), ports: cableDefinition().ports.map((p) => ({ ...p, shape: 'ac' })) })
    const graph = graphWith([conn(1, [1, 11], [4, 31])], [pc1, monitor, cable4], {
      definitions: [graphDefinitionOf(), monitorDefinition(), acCable],
    })
    expect(toDiagram(graph).lines[0].families).toEqual(['video', 'power'])
  })

  test('相手の印も、線と同じ仲間を持つ', () => {
    const graph = graphWith([conn(1, [1, 12], [3, 12])], [pc1, pc3], {
      diagrams: twoDiagrams,
      diagram_items: [onDiagram(1), onDiagram(3, 300)],
    })
    const graphOne = { ...graph, diagram_items: [onDiagram(1)] }
    expect(toDiagramOn(graphOne, 1).stubs.map((s) => s.families)).toEqual([['network']])
  })
})

describe('narrow（種類で絞る）', () => {
  // PC 1 の HDMI 出力 → モニターの HDMI 入力（映像）、PC 1 の LAN → PC 3 の LAN（ネットワーク）。
  // PC 3 の HDMI 出力 → モニターの USB-C（映像と USB）
  const graph = graphWith([conn(1, [1, 11], [2, 21]), conn(2, [1, 12], [3, 12]), conn(3, [3, 11], [2, 22])], [pc1, monitor, pc3])

  test('絞らない（null）ときは、同じものを返す', () => {
    const content = toDiagram(graph)
    expect(narrow(content, null)).toBe(content)
  })

  test('その仲間でない線は消える。両方の仲間に入る線は残る', () => {
    expect(narrow(toDiagram(graph), 'usb').lines.map((l) => l.key)).toEqual(['c3'])
    expect(narrow(toDiagram(graph), 'video').lines.map((l) => l.key)).toEqual(['c1', 'c3'])
    expect(narrow(toDiagram(graph), 'power').lines).toEqual([])
  })

  test('箱は消さない。その仲間の端子を持たず、見えている線の端でもない箱と端子に dim。位置は変えない', () => {
    const content = toDiagram(graph)
    const { boxes } = narrow(content, 'usb')
    // PC 3 は USB の端子を持たないが、見えている変換の線（HDMI → USB-C）の端なので、薄くしない
    expect(boxes.map((b) => [b.itemId, b.x, b.y, b.dim])).toEqual([
      [1, 0, 0, true],
      [2, 300, 0, false],
      [3, 600, 0, false],
    ])
    // モニターは USB-C だけが濃い
    expect(boxes[1].ports.map((p) => [p.portId, p.dim])).toEqual([
      [21, true],
      [22, false],
    ])
    // PC 3 は、線の端の HDMI 出力は濃く、LAN は薄い
    expect(boxes[2].ports.map((p) => [p.portId, p.dim])).toEqual([
      [11, false],
      [12, true],
    ])
  })

  test('相手の印の端の箱と端子も、薄くしない', () => {
    // PC 1 だけが載っている。HDMI 出力 → モニターの USB-C（この図に無い）の印は、USB に絞っても残る
    const one = graphWith([conn(1, [1, 11], [2, 22])], [pc1, monitor], { diagram_items: [onDiagram(1)] })
    const { boxes, stubs } = narrow(toDiagram(one), 'usb')
    expect(stubs.map((s) => s.key)).toEqual(['s1-11'])
    expect(boxes[0].dim).toBe(false)
    expect(boxes[0].ports.map((p) => [p.portId, p.dim])).toEqual([
      [11, false],
      [12, true],
    ])
  })

  test('相手の印も、同じに絞る', () => {
    const one = graphWith([conn(1, [1, 11], [2, 21]), conn(2, [1, 12], [3, 12])], [pc1, monitor, pc3], {
      diagram_items: [onDiagram(1)],
    })
    const content = toDiagram(one)
    expect(content.stubs.map((s) => s.key)).toEqual(['s1-11', 's1-12'])
    expect(narrow(content, 'network').stubs.map((s) => s.key)).toEqual(['s1-12'])
    expect(narrow(content, 'audio').stubs).toEqual([])
  })
})

describe('offDiagram（この図に載せられる実物）', () => {
  test('この図に無い実物。線として描くケーブルは入れない（両端の箱を載せれば線になる）。並びは graph の順', () => {
    const graph = graphWith([conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])], [pc1, monitor, pc3, cable4, cable5], {
      diagrams: twoDiagrams,
      diagram_items: [onDiagram(1), onDiagram(2, 0, 0, 2)],
    })
    expect(offDiagram(graph, 2).map((i) => i.id)).toEqual([1, 3, 5])
    expect(offDiagram(graph, 1).map((i) => i.id)).toEqual([2, 3, 5])
  })
})

describe('id と位置', () => {
  test('nodeId と handleId は、種類ごとに重ならない文字列', () => {
    expect(nodeId(12)).toBe('item-12')
    expect(handleId(34)).toBe('port-34')
    expect(itemIdOfNode(nodeId(12))).toBe(12)
    expect(itemIdOfNode('port-12')).toBeNull()
  })

  test('layoutPositions は、整数に丸め、±100000 に収める', () => {
    expect(
      layoutPositions([
        { itemId: 1, x: 10.6, y: -3.2 },
        { itemId: 2, x: 100000.4, y: -200000 },
        { itemId: 3, x: -0.4, y: 0.5 },
      ]),
    ).toEqual([
      { id: 1, x: 11, y: -3 },
      { id: 2, x: 100000, y: -100000 },
      { id: 3, x: 0, y: 1 },
    ])
  })
})

describe('portIdOfHandle', () => {
  test('handleId の逆。形が違えば null', async () => {
    const { portIdOfHandle } = await import('./model')
    expect(portIdOfHandle(handleId(34))).toBe(34)
    expect(portIdOfHandle('port-0')).toBeNull()
    expect(portIdOfHandle('item-3')).toBeNull()
    expect(portIdOfHandle(null)).toBeNull()
  })
})

describe('selectionKey（選んでいるものを見分ける文字。Editor と一覧で共用）', () => {
  test('実物は i と id、線と印は key のまま', () => {
    expect(selectionKey({ type: 'item', itemId: 3 })).toBe('i3')
    expect(selectionKey({ type: 'line', key: 'k4' })).toBe('k4')
    expect(selectionKey({ type: 'stub', key: 's1-11' })).toBe('s1-11')
  })
})

describe('toDiagram の線のずれ（diagram_lines）', () => {
  const row = (diagram_id: number, connection_id: number, dx: number) => ({ diagram_id, connection_id, dx })
  test('その図のその線の行の dx が shift に入る。行が無い線は 0', () => {
    const g = graphWith([conn(1, [1, 11], [2, 21]), conn(2, [3, 12], [2, 22])], [pc1, monitor, pc3], { diagram_lines: [row(1, 1, 16)] })
    const { lines } = toDiagram(g)
    expect(lines.find((l) => l.key === 'c1')?.shift).toBe(16)
    expect(lines.find((l) => l.key === 'c2')?.shift).toBe(0)
  })

  test('別の図の行は入らない', () => {
    const g = graphWith([conn(1, [1, 11], [2, 21])], [pc1, monitor], {
      diagrams: [
        { id: 1, name: '全体' },
        { id: 2, name: '書斎' },
      ],
      diagram_items: [onDiagram(1), onDiagram(2, 300, 0), onDiagram(1, 0, 0, 2), onDiagram(2, 300, 0, 2)],
      diagram_lines: [row(2, 1, -24)],
    })
    expect(toDiagramOn(g, 1).lines[0].shift).toBe(0)
    expect(toDiagramOn(g, 2).lines[0].shift).toBe(-24)
  })

  test('ケーブルの線は、2 つの結線のどちらの行でも入る。両方あれば、先の結線のもの', () => {
    const connections = [conn(1, [1, 11], [4, 31]), conn(2, [4, 32], [2, 21])]
    const items = [pc1, monitor, cable4]
    expect(toDiagram(graphWith(connections, items, { diagram_lines: [row(1, 2, 40)] })).lines[0].shift).toBe(40)
    expect(toDiagram(graphWith(connections, items, { diagram_lines: [row(1, 1, -8)] })).lines[0].shift).toBe(-8)
    expect(toDiagram(graphWith(connections, items, { diagram_lines: [row(1, 1, -8), row(1, 2, 40)] })).lines[0].shift).toBe(-8)
  })

  test('結線が替わる（挿し直した・ケーブルをはさんだ）と、古い結線の行は、新しい線に付かない', () => {
    // 結線 3 の行が残ったまま、線は結線 70 になった（取り直す前の控え）。ほかの線にも付かない
    const g = graphWith([conn(70, [3, 12], [2, 22]), conn(1, [1, 11], [2, 21])], [pc1, monitor, pc3], { diagram_lines: [row(1, 3, 32)] })
    expect(toDiagram(g).lines.map((l) => l.shift)).toEqual([0, 0])
  })
})
