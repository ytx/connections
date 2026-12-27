import { describe, expect, test } from 'vitest'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import type { Furniture, GraphDefinition, Item } from '../types'
import {
  MARK_CM,
  PX_PER_CM,
  carried,
  clampToRoom,
  footprint,
  furnitureCm,
  furnitureNodePosition,
  furnitureUnder,
  furnitureSpot,
  roomCenter,
  rotateFurniture,
  rotationFits,
  turned,
  itemCenterCm,
  itemNodePosition,
  toCm,
  toPlan,
  toPx,
} from './planModel'

const placed = (over: Partial<Item>): Item => itemOf({ room_id: 1, plan_x_cm: 0, plan_y_cm: 0, ...over })
const sized = (width_cm: number | null, depth_cm: number | null): GraphDefinition => graphDefinitionOf({ width_cm, depth_cm })

describe('cm と px', () => {
  test('1 cm は 2 px。丸は 20 cm', () => {
    expect(PX_PER_CM).toBe(2)
    expect(MARK_CM).toBe(20)
    expect(toPx(120)).toBe(240)
  })

  test('toCm(toPx(n)) === n（0〜5000 の全部）', () => {
    for (let n = 0; n <= 5000; n++) expect(toCm(toPx(n))).toBe(n)
  })

  test('toCm は整数に丸める（-0 は 0）', () => {
    expect(toCm(241)).toBe(121)
    expect(toCm(240.9)).toBe(120)
    expect(Object.is(toCm(-0.4), 0)).toBe(true)
  })
})

describe('footprint', () => {
  const def = sized(60, 30)
  test.each([
    [0, 60, 30],
    [90, 30, 60],
    [180, 60, 30],
    [270, 30, 60],
  ] as const)('向き %i → 幅 %i、奥行き %i', (rotation, width_cm, depth_cm) => {
    expect(footprint(placed({ rotation }), def)).toEqual({ shape: 'rect', width_cm, depth_cm })
  })

  test('幅だけ・奥行きだけ・どちらも無い定義は、20 cm の丸', () => {
    for (const d of [sized(60, null), sized(null, 30), sized(null, null)]) {
      expect(footprint(placed({ rotation: 90 }), d)).toEqual({ shape: 'mark', width_cm: 20, depth_cm: 20 })
    }
  })
})

describe('箱の位置（中心 ⇔ 左上）', () => {
  // 向き 90・270 の長方形、小数の大きさ、丸
  const cases = [
    ['長方形 0 度', placed({ rotation: 0 }), sized(60, 30)],
    ['長方形 90 度', placed({ rotation: 90 }), sized(60, 31)],
    ['長方形 270 度、小数の大きさ', placed({ rotation: 270 }), sized(12.5, 7.3)],
    ['丸', placed({ rotation: 90 }), sized(null, null)],
  ] as const

  test.each(cases)('%s：往復で値が変わらない', (_name, item, def) => {
    const fp = footprint(item, def)
    for (const [x, y] of [
      [0, 0],
      [1, 299],
      [137, 88],
      [5000, 5000],
    ]) {
      expect(itemCenterCm(itemNodePosition(x, y, fp), fp)).toEqual({ x_cm: x, y_cm: y })
    }
  })

  test('左上は、中心から大きさの半分だけ戻ったところ', () => {
    const fp = footprint(placed({ rotation: 90 }), sized(60, 30))
    expect(itemNodePosition(100, 100, fp)).toEqual({ x: 200 - 30, y: 200 - 60 })
  })

  test('家具は左上のまま', () => {
    const f = furnitureOf({ x_cm: 33, y_cm: 7 })
    expect(furnitureNodePosition(f)).toEqual({ x: 66, y: 14 })
    expect(furnitureCm(furnitureNodePosition(f))).toEqual({ x_cm: 33, y_cm: 7 })
  })
})

describe('furnitureUnder', () => {
  const desk = furnitureOf({ id: 1, x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })
  const shelf = furnitureOf({ id: 2, name: '棚', x_cm: 100, y_cm: 60, width_cm: 40, depth_cm: 30 })
  const twin = furnitureOf({ id: 3, name: '同じ大きさ', x_cm: 100, y_cm: 60, width_cm: 40, depth_cm: 30 })

  test('中心が中にある家具。縁の上は中', () => {
    expect(furnitureUnder(60, 60, [desk])).toBe(desk)
    expect(furnitureUnder(50, 50, [desk])).toBe(desk)
    expect(furnitureUnder(170, 110, [desk])).toBe(desk)
  })

  test('どれにも無ければ null', () => {
    expect(furnitureUnder(49, 50, [desk])).toBeNull()
    expect(furnitureUnder(171, 80, [desk])).toBeNull()
    expect(furnitureUnder(10, 10, [])).toBeNull()
  })

  test('重なっていれば面積の小さいほう。同じ面積なら id の大きいほう', () => {
    expect(furnitureUnder(110, 70, [desk, shelf])).toBe(shelf)
    expect(furnitureUnder(110, 70, [shelf, desk])).toBe(shelf)
    expect(furnitureUnder(110, 70, [twin, shelf, desk])).toBe(twin)
    // 小さい家具の外で、大きい家具の中
    expect(furnitureUnder(60, 60, [desk, shelf])).toBe(desk)
  })
})

describe('carried', () => {
  const desk = furnitureOf({ id: 1, x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })
  const shelf = furnitureOf({ id: 2, name: '棚', x_cm: 100, y_cm: 60, width_cm: 40, depth_cm: 30 })
  test('乗っている実物だけ。床の実物と、重なった小さい家具に乗る実物は入らない。置いていない実物も入らない', () => {
    const onDesk = placed({ id: 1, plan_x_cm: 60, plan_y_cm: 60 })
    const onShelf = placed({ id: 2, plan_x_cm: 110, plan_y_cm: 70 })
    const onFloor = placed({ id: 3, plan_x_cm: 300, plan_y_cm: 200 })
    const notPlaced = itemOf({ id: 4 })
    const items = [onDesk, onShelf, onFloor, notPlaced]
    expect(carried(desk, items, [desk, shelf])).toEqual([onDesk])
    expect(carried(shelf, items, [desk, shelf])).toEqual([onShelf])
  })
})

describe('clampToRoom', () => {
  test('部屋の中に収める。(0, 0) と (幅, 奥行き) は通る', () => {
    const room = roomOf({ width_cm: 400, depth_cm: 300 })
    expect(clampToRoom(-5, 301, room)).toEqual({ x_cm: 0, y_cm: 300 })
    expect(clampToRoom(0, 0, room)).toEqual({ x_cm: 0, y_cm: 0 })
    expect(clampToRoom(400, 300, room)).toEqual({ x_cm: 400, y_cm: 300 })
    expect(clampToRoom(410, 20, room)).toEqual({ x_cm: 400, y_cm: 20 })
  })
})

// 定義 4（アダプタ。ポート 41、42）。定義 5（大きさのある機器、60 × 30。ポート 51）
const adapterDefinition = (): GraphDefinition =>
  graphDefinitionOf({
    id: 4,
    kind: 'adapter',
    maker: '',
    model: '',
    name: '変換アダプタ',
    ports: [
      { ...graphDefinitionOf().ports[0], id: 41, label: 'A' },
      { ...graphDefinitionOf().ports[1], id: 42, label: 'B' },
    ],
  })
const twoRooms = [roomOf({ id: 1 }), roomOf({ id: 2, name: '居間' })]
const cableItem = (id: number, over: Partial<Item> = {}) => itemOf({ id, definition_id: 3, ...over })
// ケーブル cable で a と b をつなぐ 2 つの結線
const viaCable = (cid: number, cable: number, a: { item_id: number; port_id: number }, b: { item_id: number; port_id: number }) => [
  connectionOf({ id: cid, a, b: { item_id: cable, port_id: 31 } }),
  connectionOf({ id: cid + 1, a: { item_id: cable, port_id: 32 }, b }),
]

describe('toPlan', () => {
  test('部屋と、その部屋の家具だけ', () => {
    const f1 = furnitureOf({ id: 1, room_id: 1 })
    const f2 = furnitureOf({ id: 2, room_id: 2 })
    const plan = toPlan(graphOf({ rooms: twoRooms, furniture: [f1, f2] }), 1)
    expect(plan.room).toEqual(twoRooms[0])
    expect(plan.furniture).toEqual([f1])
  })

  test('ほかの部屋の実物は placed に入らず、unplaced に部屋の名前つきで入る。置いていない機器は unplaced に null で入る。ケーブルはどこにも入らない', () => {
    const graph = graphOf({
      rooms: twoRooms,
      furniture: [furnitureOf({ id: 1, room_id: 1 })],
      definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition(), adapterDefinition()],
      items: [
        placed({ id: 1, plan_x_cm: 60, plan_y_cm: 60, name: '机の PC' }),
        itemOf({ id: 2, definition_id: 2, room_id: 2, plan_x_cm: 10, plan_y_cm: 10 }),
        itemOf({ id: 3, name: '予備' }),
        cableItem(4),
        itemOf({ id: 5, definition_id: 4 }),
      ],
    })
    const plan = toPlan(graph, 1)
    expect(plan.placed.map((p) => [p.item.id, p.title, p.on?.name ?? null, p.footprint.shape])).toEqual([[1, '机の PC', '机', 'mark']])
    expect(plan.unplaced.map((c) => [c.item.id, c.title, c.roomName])).toEqual([
      [2, 'メーカー MON-27 モニター', '居間'],
      [3, '予備', null],
      [5, '変換アダプタ', null],
    ])
  })

  test('つないでいない、置いていないときは、線は無い', () => {
    const plan = toPlan(graphOf({ rooms: twoRooms }), 1)
    expect(plan.links).toEqual([])
    expect(plan.elsewhere).toEqual([])
  })

  describe('線と直線距離（Review Focus 3）', () => {
    const defs = [graphDefinitionOf(), monitorDefinition(), cableDefinition(), adapterDefinition()]
    const pc = (over: Partial<Item> = {}) => placed({ id: 1, plan_x_cm: 0, plan_y_cm: 0, ...over })
    const monitor = (over: Partial<Item> = {}) => placed({ id: 2, definition_id: 2, plan_x_cm: 300, plan_y_cm: 400, ...over })
    const rooms = [roomOf({ id: 1, width_cm: 1000, depth_cm: 1000 }), roomOf({ id: 2, name: '居間' })]
    const hdmi = (cable: Partial<Item> = {}, a: Partial<Item> = {}, b: Partial<Item> = {}) =>
      graphOf({
        rooms,
        definitions: defs,
        items: [pc(a), monitor(b), cableItem(3, cable)],
        connections: viaCable(1, 3, { item_id: 1, port_id: 11 }, { item_id: 2, port_id: 21 }),
      })

    test('(0,0) と (300,400) は 500。ラベルはケーブルの名前と長さ。150 < 500 で足りない', () => {
      expect(toPlan(hdmi(), 1).links).toEqual([
        { key: 'k3', fromItemId: 1, toItemId: 2, cableItemId: 3, label: 'HDMI ケーブル（150 cm）', distance_cm: 500, length_cm: 150, short: true },
      ])
    })

    test('1. 高さが片方だけ → 高さの差を含めない', () => {
      expect(toPlan(hdmi({}, { height_cm: 0 }), 1).links[0].distance_cm).toBe(500)
      expect(toPlan(hdmi({}, {}, { height_cm: 120 }), 1).links[0].distance_cm).toBe(500)
    })

    test('両方の高さがあれば含める（0 と 120 → 514.2）', () => {
      expect(toPlan(hdmi({}, { height_cm: 0 }, { height_cm: 120 }), 1).links[0].distance_cm).toBe(514.2)
    })

    test('2. 長さの分からないケーブル → 距離だけ（length は null、short は false）', () => {
      const graph = hdmi()
      graph.definitions = graph.definitions.map((d) => (d.id === 3 ? { ...d, cable_length_cm: null } : d))
      expect(toPlan(graph, 1).links[0]).toMatchObject({ label: 'HDMI ケーブル', length_cm: null, distance_cm: 500, short: false })
    })

    test('3. 実物ごとの上書きの長さが、定義の長さより優先', () => {
      expect(toPlan(hdmi({ cable_length_cm: 600 }), 1).links[0]).toMatchObject({ label: 'HDMI ケーブル（6 m）', length_cm: 600, short: false })
    })

    test('4. 長さと距離がちょうど同じ → 知らせない。0.1 足りなければ知らせる', () => {
      expect(toPlan(hdmi({ cable_length_cm: 500 }), 1).links[0].short).toBe(false)
      expect(toPlan(hdmi({ cable_length_cm: 499.9 }), 1).links[0].short).toBe(true)
    })

    test('5. 片方が別の部屋 → 線にせず、「別の部屋へ」に部屋の名前', () => {
      const plan = toPlan(hdmi({}, {}, { room_id: 2, plan_x_cm: 10, plan_y_cm: 10 }), 1)
      expect(plan.links).toEqual([])
      expect(plan.elsewhere).toEqual([{ key: 'k3', itemId: 1, label: 'HDMI ケーブル（150 cm）', otherTitle: 'メーカー MON-27 モニター', otherRoomName: '居間' }])
      // 別の部屋の側から見ても同じ
      expect(toPlan(hdmi({}, {}, { room_id: 2, plan_x_cm: 10, plan_y_cm: 10 }), 2).elsewhere).toEqual([
        { key: 'k3', itemId: 2, label: 'HDMI ケーブル（150 cm）', otherTitle: 'メーカー PC-1 パソコン', otherRoomName: '書斎' },
      ])
    })

    test('6. 片方が置いていない → 線にせず、「別の部屋へ」に部屋の名前は null', () => {
      const plan = toPlan(hdmi({}, {}, { room_id: null, plan_x_cm: null, plan_y_cm: null }), 1)
      expect(plan.links).toEqual([])
      expect(plan.elsewhere).toEqual([expect.objectContaining({ itemId: 1, otherRoomName: null })])
    })

    test('両方とも、ほかの部屋・置いていない → どちらにも出ない', () => {
      const plan = toPlan(hdmi({}, { room_id: 2 }, { room_id: null, plan_x_cm: null, plan_y_cm: null }), 1)
      expect(plan.links).toEqual([])
      expect(plan.elsewhere).toEqual([])
    })

    test('7. 相手がアダプタ → ふつうに計算する', () => {
      const graph = graphOf({
        rooms,
        definitions: defs,
        items: [pc(), placed({ id: 2, definition_id: 4, plan_x_cm: 30, plan_y_cm: 40 }), cableItem(3)],
        connections: viaCable(1, 3, { item_id: 1, port_id: 11 }, { item_id: 2, port_id: 41 }),
      })
      expect(toPlan(graph, 1).links).toEqual([
        { key: 'k3', fromItemId: 1, toItemId: 2, cableItemId: 3, label: 'HDMI ケーブル（150 cm）', distance_cm: 50, length_cm: 150, short: false },
      ])
    })

    test('ケーブルをはさまない線は、ラベルと長さが null、short は false', () => {
      const graph = graphOf({ rooms, definitions: defs, items: [pc(), monitor()], connections: [connectionOf({ id: 7 })] })
      expect(toPlan(graph, 1).links).toEqual([{ key: 'c7', fromItemId: 1, toItemId: 2, cableItemId: null, label: null, distance_cm: 500, length_cm: null, short: false }])
    })

    test('8. 相手がケーブル（ケーブルどうしの鎖）→ 距離を計算しない。「別の部屋へ」にも出さない（ケーブルは置けないため）', () => {
      // PC —(ケーブル 3)—(ケーブル 4)— モニター。どちらのケーブルも 1 本の線にならない
      const graph = graphOf({
        rooms,
        definitions: defs,
        items: [pc(), monitor(), cableItem(3), cableItem(4)],
        connections: [
          connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 3, port_id: 31 } }),
          connectionOf({ id: 2, a: { item_id: 3, port_id: 32 }, b: { item_id: 4, port_id: 31 } }),
          connectionOf({ id: 3, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
        ],
      })
      const plan = toPlan(graph, 1)
      expect(plan.links).toEqual([])
      expect(plan.elsewhere).toEqual([])
    })

    test('片側だけつながったケーブル（1 本の線にならない）も、「別の部屋へ」に出さない', () => {
      const graph = graphOf({
        rooms,
        definitions: defs,
        items: [pc(), cableItem(3)],
        connections: [connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 3, port_id: 31 } })],
      })
      expect(toPlan(graph, 1).elsewhere).toEqual([])
    })

    test('9. 同じ実物の 2 つのポート → 距離 0', () => {
      const graph = graphOf({
        rooms,
        definitions: defs,
        items: [pc(), cableItem(3)],
        connections: viaCable(1, 3, { item_id: 1, port_id: 11 }, { item_id: 1, port_id: 12 }),
      })
      expect(toPlan(graph, 1).links).toEqual([
        { key: 'k3', fromItemId: 1, toItemId: 1, cableItemId: 3, label: 'HDMI ケーブル（150 cm）', distance_cm: 0, length_cm: 150, short: false },
      ])
    })
  })

  describe('種類で絞る（only）', () => {
    // PC 1（0, 0）、モニター 2（300, 400）、PC 3（600, 0）。PC 1 の HDMI → モニターの HDMI（映像、ケーブル 4 をはさむ。150 cm で足りない）、
    // PC 1 の LAN → PC 3 の LAN（ネットワーク、直接）、PC 1 の LAN は使っているので、PC 3 の HDMI → 別の部屋のモニター 5 の USB-C（映像と USB）
    const defs = [graphDefinitionOf(), monitorDefinition(), cableDefinition()]
    const rooms = [roomOf({ id: 1, width_cm: 1000, depth_cm: 1000 }), roomOf({ id: 2, name: '居間' })]
    const graph = () =>
      graphOf({
        rooms,
        definitions: defs,
        furniture: [furnitureOf()],
        items: [
          placed({ id: 1, plan_x_cm: 0, plan_y_cm: 0 }),
          placed({ id: 2, definition_id: 2, plan_x_cm: 300, plan_y_cm: 400 }),
          placed({ id: 3, plan_x_cm: 600, plan_y_cm: 0 }),
          cableItem(4),
          placed({ id: 5, definition_id: 2, room_id: 2 }),
        ],
        connections: [
          ...viaCable(1, 4, { item_id: 1, port_id: 11 }, { item_id: 2, port_id: 21 }),
          connectionOf({ id: 3, a: { item_id: 1, port_id: 12 }, b: { item_id: 3, port_id: 12 } }),
          connectionOf({ id: 4, a: { item_id: 3, port_id: 11 }, b: { item_id: 5, port_id: 22 } }),
        ],
      })

    test('絞らないときは、すべての線。どの実物も dim でない。only は null', () => {
      const plan = toPlan(graph(), 1)
      expect(plan.only).toBeNull()
      expect(plan.links.map((l) => l.key)).toEqual(['k4', 'c3'])
      expect(plan.elsewhere.map((e) => e.key)).toEqual(['c4'])
      expect(plan.placed.map((p) => p.dim)).toEqual([false, false, false])
    })

    test('ネットワーク：その仲間の線だけ。距離と「足りない」も、出ている線の分だけ。仲間の端子を持たない実物は dim', () => {
      const plan = toPlan(graph(), 1, 'network')
      expect(plan.only).toBe('network')
      expect(plan.links).toEqual([{ key: 'c3', fromItemId: 1, toItemId: 3, cableItemId: null, label: null, distance_cm: 600, length_cm: null, short: false }])
      expect(plan.links.some((l) => l.short)).toBe(false)
      expect(plan.elsewhere).toEqual([])
      // モニターは LAN を持たない
      expect(plan.placed.map((p) => [p.item.id, p.dim])).toEqual([
        [1, false],
        [2, true],
        [3, false],
      ])
      // 家具は消さない（描く側が薄くする）。置いていない実物の一覧も変えない
      expect(plan.furniture).toHaveLength(1)
      expect(plan.unplaced).toEqual(toPlan(graph(), 1).unplaced)
    })

    test('USB：両端で仲間が違う線（「別の部屋へ」）も、どちらかの仲間で残る。見えている線の端の実物は薄くしない', () => {
      const plan = toPlan(graph(), 1, 'usb')
      expect(plan.links).toEqual([])
      expect(plan.elsewhere.map((e) => e.key)).toEqual(['c4'])
      // PC 3 は USB の端子を持たないが、「別の部屋へ」の線の端
      expect(plan.placed.map((p) => p.dim)).toEqual([true, false, false])
    })

    test('映像：ケーブルをはさむ線は、両端の機器の端子で決まる', () => {
      const plan = toPlan(graph(), 1, 'video')
      expect(plan.links.map((l) => [l.key, l.short])).toEqual([['k4', true]])
      expect(plan.elsewhere.map((e) => e.key)).toEqual(['c4'])
    })
  })

  test('無い部屋は、壊れた内容として投げる', () => {
    expect(() => toPlan(graphOf({ rooms: twoRooms }), 9)).toThrow()
  })
})

describe('新しく置く位置と、回した向き', () => {
  test('実物は部屋の真ん中（整数に丸める）', () => {
    expect(roomCenter(roomOf({ width_cm: 400, depth_cm: 300 }))).toEqual({ x_cm: 200, y_cm: 150 })
    expect(roomCenter(roomOf({ width_cm: 401, depth_cm: 301 }))).toEqual({ x_cm: 201, y_cm: 151 })
  })

  test('家具は、左上の角が「真ん中 − 大きさの半分」。部屋と同じ大きさなら (0, 0)', () => {
    const room = roomOf({ width_cm: 400, depth_cm: 300 })
    expect(furnitureSpot(room, 120, 50)).toEqual({ x_cm: 140, y_cm: 125 })
    expect(furnitureSpot(room, 121, 51)).toEqual({ x_cm: 140, y_cm: 125 })
    expect(furnitureSpot(room, 400, 300)).toEqual({ x_cm: 0, y_cm: 0 })
  })

  test('90 度ずつ回す。270 の次は 0', () => {
    expect([0, 90, 180, 270].map((r) => turned(r as 0 | 90 | 180 | 270))).toEqual([90, 180, 270, 0])
  })
})

describe('rotateFurniture（家具を時計回りに 90 度回す）', () => {
  // 回した結果を、次の回の家具と実物に戻す
  const apply = (f: Furniture, riders: Item[], r: ReturnType<typeof rotateFurniture>): [Furniture, Item[]] => [
    { ...f, ...r.furniture },
    riders.map((i) => {
      const p = r.items.find((x) => x.id === i.id)!
      return { ...i, plan_x_cm: p.x_cm, plan_y_cm: p.y_cm, rotation: p.rotation }
    }),
  ]

  test('計画の例：机 (100, 100) 120 × 60、上の実物 (130, 110) 向き 0 → 机 (130, 70) 60 × 120、実物 (180, 100) 向き 90', () => {
    const desk = furnitureOf({ x_cm: 100, y_cm: 100, width_cm: 120, depth_cm: 60 })
    const pc = itemOf({ room_id: 1, plan_x_cm: 130, plan_y_cm: 110, rotation: 0 })
    expect(rotateFurniture(desk, [pc])).toEqual({
      furniture: { id: 1, x_cm: 130, y_cm: 70, width_cm: 60, depth_cm: 120 },
      items: [{ id: 1, x_cm: 180, y_cm: 100, rotation: 90 }],
    })
  })

  test('向きは 270 の次が 0', () => {
    const desk = furnitureOf({ x_cm: 100, y_cm: 100 })
    const pc = itemOf({ room_id: 1, plan_x_cm: 130, plan_y_cm: 110, rotation: 270 })
    expect(rotateFurniture(desk, [pc]).items[0].rotation).toBe(0)
  })

  test.each([
    ['幅と奥行きの差が偶数', 120, 60],
    ['幅と奥行きの差が奇数', 121, 60],
    ['奥行きのほうが大きく、差が奇数', 45, 90],
  ])('4 回で、家具も上の実物も、元の位置・大きさ・向きに戻る（%s）', (_name, width_cm, depth_cm) => {
    const start = furnitureOf({ x_cm: 101, y_cm: 77, width_cm, depth_cm })
    const riders = [
      itemOf({ id: 1, room_id: 1, plan_x_cm: 130, plan_y_cm: 110, rotation: 0 }),
      itemOf({ id: 2, room_id: 1, plan_x_cm: 101, plan_y_cm: 77, rotation: 90 }),
      itemOf({ id: 3, room_id: 1, plan_x_cm: 101 + width_cm, plan_y_cm: 77 + depth_cm, rotation: 180 }),
    ]
    let f = start
    let items = riders
    const seen: string[] = []
    for (let n = 0; n < 4; n++) {
      ;[f, items] = apply(f, items, rotateFurniture(f, items))
      seen.push(`${f.x_cm},${f.y_cm},${f.width_cm}x${f.depth_cm}`)
      // 回した後も、上の実物は家具の上にある（縁の上は中）
      for (const i of items) {
        expect(i.plan_x_cm! >= f.x_cm && i.plan_x_cm! <= f.x_cm + f.width_cm).toBe(true)
        expect(i.plan_y_cm! >= f.y_cm && i.plan_y_cm! <= f.y_cm + f.depth_cm).toBe(true)
      }
    }
    // 1 回目と 3 回目は、幅と奥行きが入れ替わっている
    expect(seen[0]).toContain(`${depth_cm}x${width_cm}`)
    expect(f).toEqual(start)
    expect(items).toEqual(riders)
  })

  test.each([
    ['幅と奥行きの差が偶数', 120, 60],
    ['幅と奥行きの差が奇数', 121, 60],
    ['奥行きのほうが大きく、差が奇数', 45, 90],
  ])('上の実物が縁ぎりぎり（中心が境目の上）でも、毎回 carried で集め直して 4 回回すと、家具も実物も元に戻る（%s）', (_name, width_cm, depth_cm) => {
    const start = furnitureOf({ x_cm: 101, y_cm: 77, width_cm, depth_cm })
    // 4 つの縁の上（角と、辺の途中）。床の実物（縁のすぐ外）は、どの回でも集めない
    const edges = [
      itemOf({ id: 1, room_id: 1, plan_x_cm: 101, plan_y_cm: 77, rotation: 0 }),
      itemOf({ id: 2, room_id: 1, plan_x_cm: 101 + width_cm, plan_y_cm: 90, rotation: 90 }),
      itemOf({ id: 3, room_id: 1, plan_x_cm: 120, plan_y_cm: 77 + depth_cm, rotation: 180 }),
      itemOf({ id: 4, room_id: 1, plan_x_cm: 101 + width_cm, plan_y_cm: 77 + depth_cm, rotation: 270 }),
    ]
    const floor = itemOf({ id: 5, room_id: 1, plan_x_cm: 100, plan_y_cm: 76 })
    let f = start
    let items = [...edges, floor]
    for (let n = 0; n < 4; n++) {
      const riders = carried(f, items, [f])
      expect(riders.map((i) => i.id), `${n + 1} 回目に集める実物`).toEqual([1, 2, 3, 4])
      const [next, moved] = apply(f, riders, rotateFurniture(f, riders))
      f = next
      items = items.map((i) => moved.find((m) => m.id === i.id) ?? i)
    }
    expect(f).toEqual(start)
    expect(items).toEqual([...edges, floor])
  })

  test('上に何も無い家具は、家具だけ', () => {
    expect(rotateFurniture(furnitureOf({ x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 }), [])).toEqual({
      furniture: { id: 1, x_cm: 80, y_cm: 20, width_cm: 60, depth_cm: 120 },
      items: [],
    })
  })

  test('正方形の家具は、位置も大きさも変わらず、上の実物だけが回る', () => {
    const table = furnitureOf({ x_cm: 100, y_cm: 100, width_cm: 80, depth_cm: 80 })
    const pc = itemOf({ room_id: 1, plan_x_cm: 110, plan_y_cm: 120, rotation: 0 })
    expect(rotateFurniture(table, [pc])).toEqual({
      furniture: { id: 1, x_cm: 100, y_cm: 100, width_cm: 80, depth_cm: 80 },
      // u = 10、v = 20 → (100 + 80 − 20, 100 + 10)
      items: [{ id: 1, x_cm: 160, y_cm: 110, rotation: 90 }],
    })
  })
})

describe('rotationFits（回した後が、部屋に収まるか）', () => {
  const room = roomOf({ width_cm: 400, depth_cm: 300 })
  test('収まる。壁の上（家具の端が部屋の端ちょうど、実物の中心が壁の上）も収まる', () => {
    expect(rotationFits({ furniture: { id: 1, x_cm: 0, y_cm: 180, width_cm: 400, depth_cm: 120 }, items: [{ id: 1, x_cm: 400, y_cm: 300, rotation: 90 }] }, room)).toBe(true)
  })
  test('家具が、右・下・左・上に出ると、収まらない', () => {
    const f = { id: 1, width_cm: 60, depth_cm: 120 }
    expect(rotationFits({ furniture: { ...f, x_cm: 341, y_cm: 0 }, items: [] }, room)).toBe(false)
    expect(rotationFits({ furniture: { ...f, x_cm: 0, y_cm: 181 }, items: [] }, room)).toBe(false)
    expect(rotationFits({ furniture: { ...f, x_cm: -1, y_cm: 0 }, items: [] }, room)).toBe(false)
    expect(rotationFits({ furniture: { ...f, x_cm: 0, y_cm: -1 }, items: [] }, room)).toBe(false)
  })
  test('上の実物の中心が部屋の外に出ると、収まらない', () => {
    const furniture = { id: 1, x_cm: 0, y_cm: 0, width_cm: 60, depth_cm: 120 }
    expect(rotationFits({ furniture, items: [{ id: 1, x_cm: -1, y_cm: 10, rotation: 90 }] }, room)).toBe(false)
    expect(rotationFits({ furniture, items: [{ id: 1, x_cm: 10, y_cm: 301, rotation: 90 }] }, room)).toBe(false)
  })
})
