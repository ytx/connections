import { describe, expect, test } from 'vitest'
import { ApiFailure } from '../api/client'
import { createQueryClient } from '../app/queryClient'
import { json, stubApi } from '../test/definitions'
import { cableDefinition, connectionOf, furnitureOf, graphOf, itemOf, placeOf, roomOf } from '../test/places'
import {
  addItem,
  afterRoomDeleted,
  afterRoomSaved,
  connect,
  createPlace,
  createRoom,
  deleteItem,
  deletePlace,
  deleteRoom,
  disconnect,
  getGraph,
  listPlaces,
  moveConnection,
  renamePlace,
  saveRoomLayout,
  swapCable,
  updateItem,
  updateRoom,
} from './api'
import { createFurniture, createPlacedItem, deleteFurniture, placeItem, updateFurniture } from './plan/editApi'

const ok = () => json({ ok: true })
const direct = () => json({ connections: [connectionOf()], item: null, definition: null }, 201)

describe('places/api', () => {
  test('場所の一覧、作る、名前を変える、消す、内容の取得の、パスと本文', async () => {
    const calls = stubApi({
      'GET /api/places': () => json({ places: [placeOf()] }),
      'POST /api/places': () => json({ place: placeOf({ id: 2, name: '事務所' }) }, 201),
      'PUT /api/places/2': () => json({ place: placeOf({ id: 2, name: '倉庫' }) }),
      'DELETE /api/places/2': ok,
      'GET /api/places/1/graph': () => json(graphOf()),
    })
    expect(await listPlaces()).toEqual([placeOf()])
    expect((await createPlace('事務所')).id).toBe(2)
    expect((await renamePlace(2, '倉庫')).name).toBe('倉庫')
    await deletePlace(2)
    expect((await getGraph(1)).items).toHaveLength(2)
    expect(calls.map((c) => c.body)).toEqual([undefined, { name: '事務所' }, { name: '倉庫' }, undefined, undefined])
  })

  test('実物の追加（開いている図の diagram_id を送る）、変更（name と cable_length_cm の両方を送る）、削除', async () => {
    const calls = stubApi({
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 9, definition_id: 3 }), definition: cableDefinition() }, 201),
      'PUT /api/items/9': () => json({ item: itemOf({ id: 9, name: 'テレビ裏' }) }),
      'DELETE /api/items/9': ok,
    })
    const added = await addItem(1, { definition_id: 3, x: 10, y: -20 }, 4)
    expect(added.definition.kind).toBe('cable')
    await updateItem(9, { name: 'テレビ裏', cable_length_cm: null })
    await deleteItem(9)
    expect(calls.map((c) => c.body)).toEqual([
      { diagram_id: 4, definition_id: 3, name: null, x: 10, y: -20, cable_length_cm: null },
      { name: 'テレビ裏', cable_length_cm: null },
      undefined,
    ])
  })

  test('実物を足す本文は、definition_id か catalog_definition_id の、片方のキーだけ（もう片方を null で送らない）', async () => {
    const calls = stubApi({ 'POST /api/places/1/items': () => json({ item: itemOf({ id: 9, definition_id: 3 }), definition: cableDefinition() }, 201) })
    await addItem(1, { catalog_definition_id: 5, x: 1, y: 2 }, 4)
    await createPlacedItem(1, { catalog_definition_id: 6 }, { room_id: 3, x_cm: 10, y_cm: 20, rotation: 0, height_cm: null })
    await createPlacedItem(1, { definition_id: 7 }, { room_id: 3, x_cm: 10, y_cm: 20, rotation: 0, height_cm: null })
    expect(calls.map((c) => c.body)).toEqual([
      { diagram_id: 4, catalog_definition_id: 5, name: null, x: 1, y: 2, cable_length_cm: null },
      { catalog_definition_id: 6, name: null, placement: { room_id: 3, x_cm: 10, y_cm: 20, rotation: 0, height_cm: null } },
      { definition_id: 7, name: null, placement: { room_id: 3, x_cm: 10, y_cm: 20, rotation: 0, height_cm: null } },
    ])
  })

  test('結線の本文の via は、null、{item_id}、{definition_id, x, y} のどれかだけ', async () => {
    const calls = stubApi({ 'POST /api/places/1/connections': direct })
    const a = { item_id: 1, port_id: 11 }
    const b = { item_id: 2, port_id: 21 }
    await connect(1, { a, b, via: null }, 4)
    await connect(1, { a, b, via: { item_id: 5 } }, 4)
    await connect(1, { a, b, via: { definition_id: 3, x: 150, y: 40 } }, 4)
    expect(calls.map((c) => c.body)).toEqual([
      { diagram_id: 4, a, b, via: null },
      { diagram_id: 4, a, b, via: { item_id: 5 } },
      { diagram_id: 4, a, b, via: { definition_id: 3, x: 150, y: 40 } },
    ])
  })

  test('結線を外す、ケーブルを替える（{item_id} か {definition_id}）', async () => {
    const result = { connections: [connectionOf()], item: itemOf({ id: 22 }), definition: cableDefinition() }
    const calls = stubApi({
      'DELETE /api/connections/4': ok,
      'POST /api/items/20/swap': () => json(result),
    })
    await disconnect(4)
    expect((await swapCable(20, { item_id: 21 })).item?.id).toBe(22)
    await swapCable(20, { definition_id: 3 })
    expect(calls.map((c) => c.body)).toEqual([undefined, { item_id: 21 }, { definition_id: 3 }])
  })

  test('結線の端を替える：from と to だけを送り、応答の結線を読む。誤りのコードは、そのまま', async () => {
    const moved = connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 21 }, warning: 'gender' })
    const calls = stubApi({
      'POST /api/connections/4/move': () => json({ connections: [moved], item: null, definition: null }, 201),
      'POST /api/connections/5/move': () =>
        json({ error: { code: 'PORT_TAKEN', message: 'そのポートには、すでに結線があります。読み込み直してください' } }, 409),
      'POST /api/connections/6/move': () =>
        json({ error: { code: 'VALIDATION', message: '入力を確かめてください', fields: { to: 'この場所の実物のポートを選んでください' } } }, 422),
    })
    const from = { item_id: 1, port_id: 11 }
    const to = { item_id: 1, port_id: 12 }
    const result = await moveConnection(4, from, to)
    expect(result.connections).toEqual([moved])
    expect(result.item).toBeNull()
    // 余計なキー（画面の側で持っている欄）は送らない
    await expect(moveConnection(5, { ...from, extra: 1 } as typeof from, to)).rejects.toMatchObject({ error: { status: 409, code: 'PORT_TAKEN' } })
    const failure = await moveConnection(6, from, to).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(ApiFailure)
    expect((failure as ApiFailure).error).toMatchObject({ status: 422, code: 'VALIDATION', fields: { to: 'この場所の実物のポートを選んでください' } })
    expect(calls.map((c) => c.body)).toEqual([
      { from, to },
      { from, to },
      { from, to },
    ])
  })

  test('部屋を作る、変える、消す', async () => {
    const calls = stubApi({
      'POST /api/places/1/rooms': () => json({ room: roomOf({ id: 4 }) }, 201),
      'PUT /api/rooms/4': () => json({ room: roomOf({ id: 4, name: '居間', width_cm: 500 }) }),
      'DELETE /api/rooms/4': ok,
    })
    expect(await createRoom(1, { name: '書斎', width_cm: 400, depth_cm: 300 })).toEqual(roomOf({ id: 4 }))
    expect((await updateRoom(4, { name: '居間', width_cm: 500, depth_cm: 300 })).width_cm).toBe(500)
    await deleteRoom(4)
    expect(calls.map((c) => c.key)).toEqual(['POST /api/places/1/rooms', 'PUT /api/rooms/4', 'DELETE /api/rooms/4'])
    expect(calls.map((c) => c.body)).toEqual([
      { name: '書斎', width_cm: 400, depth_cm: 300 },
      { name: '居間', width_cm: 500, depth_cm: 300 },
      undefined,
    ])
  })

  test('家具を置く（位置つき）、変える（位置なし）、消す', async () => {
    const calls = stubApi({
      'POST /api/rooms/4/furniture': () => json({ furniture: furnitureOf({ id: 8 }) }, 201),
      'PUT /api/furniture/8': () => json({ furniture: furnitureOf({ id: 8, name: '棚', width_cm: 90 }) }),
      'DELETE /api/furniture/8': ok,
    })
    expect((await createFurniture(4, { name: '机', x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })).id).toBe(8)
    expect((await updateFurniture(8, { name: '棚', width_cm: 90, depth_cm: 60 })).name).toBe('棚')
    await deleteFurniture(8)
    expect(calls.map((c) => c.key)).toEqual(['POST /api/rooms/4/furniture', 'PUT /api/furniture/8', 'DELETE /api/furniture/8'])
    expect(calls.map((c) => c.body)).toEqual([
      { name: '机', x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 },
      { name: '棚', width_cm: 90, depth_cm: 60 },
      undefined,
    ])
  })

  test('実物を置く（5 つの欄）、外す（room_id だけ）。部屋の中の位置をまとめて保存する', async () => {
    const placed = itemOf({ id: 2, room_id: 4, plan_x_cm: 100, plan_y_cm: 80, rotation: 90, height_cm: 72.5 })
    const calls = stubApi({
      'PUT /api/items/2/placement': (body) => json({ item: (body as { room_id: number | null }).room_id === null ? itemOf({ id: 2 }) : placed }),
      'PUT /api/rooms/4/layout': ok,
    })
    expect(await placeItem(2, { room_id: 4, x_cm: 100, y_cm: 80, rotation: 90, height_cm: 72.5 })).toEqual(placed)
    expect((await placeItem(2, { room_id: null })).room_id).toBeNull()
    await saveRoomLayout(4, { furniture: [{ id: 8, x_cm: 10, y_cm: 20 }], items: [{ id: 2, x_cm: 30, y_cm: 40 }] })
    expect(calls.map((c) => c.key)).toEqual(['PUT /api/items/2/placement', 'PUT /api/items/2/placement', 'PUT /api/rooms/4/layout'])
    expect(calls.map((c) => c.body)).toEqual([
      { room_id: 4, x_cm: 100, y_cm: 80, rotation: 90, height_cm: 72.5 },
      { room_id: null },
      { furniture: [{ id: 8, x_cm: 10, y_cm: 20 }], items: [{ id: 2, x_cm: 30, y_cm: 40 }] },
    ])
  })

  test('家具を回す保存：大きさと向きは、付いている行だけに書く。余計なキーは書かない', async () => {
    const calls = stubApi({ 'PUT /api/rooms/4/layout': ok })
    const extra = { name: '机' } as object
    await saveRoomLayout(4, {
      furniture: [{ id: 8, x_cm: 80, y_cm: 20, width_cm: 60, depth_cm: 120, ...extra }, { id: 9, x_cm: 1, y_cm: 2 }],
      items: [{ id: 2, x_cm: 120, y_cm: 50, rotation: 90 }, { id: 3, x_cm: 5, y_cm: 6 }],
    })
    expect(calls.map((c) => c.body)).toEqual([
      {
        furniture: [{ id: 8, x_cm: 80, y_cm: 20, width_cm: 60, depth_cm: 120 }, { id: 9, x_cm: 1, y_cm: 2 }],
        items: [{ id: 2, x_cm: 120, y_cm: 50, rotation: 90 }, { id: 3, x_cm: 5, y_cm: 6 }],
      },
    ])
  })

  test('部屋を作った・変えた後：graph の部屋を足す・差し替える。部屋を消した後：家具を消し、実物を「置いていない」に戻す', async () => {
    const client = createQueryClient()
    const key = ['places', 1, 'graph']
    const placed = itemOf({ room_id: 4, plan_x_cm: 100, plan_y_cm: 80, rotation: 90, height_cm: 72.5 })
    const other = itemOf({ id: 2, definition_id: 2, room_id: 5, plan_x_cm: 10, plan_y_cm: 10 })
    client.setQueryData(key, graphOf({ rooms: [roomOf({ id: 4 })], furniture: [furnitureOf({ id: 8, room_id: 4 })], items: [placed, other] }))
    // 取り直しは送らせない（古い扱いにするだけ）
    client.setQueryDefaults(key, { enabled: false })
    void afterRoomSaved(client, 1, roomOf({ id: 5, name: '居間' }))
    void afterRoomSaved(client, 1, roomOf({ id: 4, name: '仕事部屋' }))
    let g = client.getQueryData<ReturnType<typeof graphOf>>(key)
    expect(g?.rooms.map((r) => [r.id, r.name])).toEqual([
      [4, '仕事部屋'],
      [5, '居間'],
    ])
    expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    void afterRoomDeleted(client, 1, 4)
    g = client.getQueryData<ReturnType<typeof graphOf>>(key)
    expect(g?.rooms.map((r) => r.id)).toEqual([5])
    expect(g?.furniture).toEqual([])
    expect(g?.items).toEqual([itemOf(), other])
  })

  test('応答の形が違えば UNKNOWN', async () => {
    stubApi({ 'POST /api/places/1/connections': () => json({ connections: [{ ...connectionOf(), warning: 'x' }], item: null, definition: null }, 201) })
    const err = await connect(1, { a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 }, via: null }, 1).catch(
      (e: unknown) => e,
    )
    expect((err as { error: { code: string } }).error.code).toBe('UNKNOWN')
  })
})

// 誤った組み合わせは、型で書けない（tsc -b で確かめる。@ts-expect-error が要らなくなると、tsc が落ちる）
// 呼ばない（型だけを確かめる）
const typeChecks = () => {
  const a = { item_id: 1, port_id: 11 }
  // @ts-expect-error via に item_id と definition_id の両方
  void connect(1, { a, b: a, via: { item_id: 1, definition_id: 2, x: 0, y: 0 } }, 1)
  // @ts-expect-error definition_id だけで、位置が無い
  void connect(1, { a, b: a, via: { definition_id: 2 } }, 1)
  // @ts-expect-error swap に両方
  void swapCable(1, { item_id: 1, definition_id: 2 })
  // @ts-expect-error cable_length_cm が無い
  void updateItem(1, { name: 'x' })
  // @ts-expect-error 外すときに位置を付ける
  void placeItem(1, { room_id: null, x_cm: 0, y_cm: 0, rotation: 0, height_cm: null })
  // @ts-expect-error 置くときに向きが無い
  void placeItem(1, { room_id: 4, x_cm: 0, y_cm: 0, height_cm: null })
  // @ts-expect-error 向きが 45
  void placeItem(1, { room_id: 4, x_cm: 0, y_cm: 0, rotation: 45, height_cm: null })
  // @ts-expect-error 家具を変えるときに位置を送る
  void updateFurniture(1, { name: '机', x_cm: 0, y_cm: 0, width_cm: 10, depth_cm: 10 })
}
void typeChecks
