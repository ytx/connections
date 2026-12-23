import { describe, expect, test } from 'vitest'
import { json, stubApi } from '../test/definitions'
import { cableDefinition, connectionOf, graphOf, itemOf, placeOf } from '../test/places'
import {
  addItem,
  connect,
  createPlace,
  deleteItem,
  deletePlace,
  disconnect,
  getGraph,
  listPlaces,
  renamePlace,
  saveLayout,
  swapCable,
  updateItem,
} from './api'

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

  test('実物の追加、変更（name と cable_length_cm の両方を送る）、削除、位置の保存', async () => {
    const calls = stubApi({
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 9, definition_id: 3 }), definition: cableDefinition() }, 201),
      'PUT /api/items/9': () => json({ item: itemOf({ id: 9, name: 'テレビ裏' }) }),
      'DELETE /api/items/9': ok,
      'PUT /api/places/1/layout': ok,
    })
    const added = await addItem(1, { definition_id: 3, x: 10, y: -20 })
    expect(added.definition.kind).toBe('cable')
    await updateItem(9, { name: 'テレビ裏', cable_length_cm: null })
    await deleteItem(9)
    await saveLayout(1, [{ id: 9, x: 1, y: 2 }])
    expect(calls.map((c) => c.body)).toEqual([
      { definition_id: 3, name: null, x: 10, y: -20, cable_length_cm: null },
      { name: 'テレビ裏', cable_length_cm: null },
      undefined,
      { items: [{ id: 9, x: 1, y: 2 }] },
    ])
  })

  test('結線の本文の via は、null、{item_id}、{definition_id, x, y} のどれかだけ', async () => {
    const calls = stubApi({ 'POST /api/places/1/connections': direct })
    const a = { item_id: 1, port_id: 11 }
    const b = { item_id: 2, port_id: 21 }
    await connect(1, { a, b, via: null })
    await connect(1, { a, b, via: { item_id: 5 } })
    await connect(1, { a, b, via: { definition_id: 3, x: 150, y: 40 } })
    expect(calls.map((c) => c.body)).toEqual([
      { a, b, via: null },
      { a, b, via: { item_id: 5 } },
      { a, b, via: { definition_id: 3, x: 150, y: 40 } },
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

  test('応答の形が違えば UNKNOWN', async () => {
    stubApi({ 'POST /api/places/1/connections': () => json({ connections: [{ ...connectionOf(), warning: 'x' }], item: null, definition: null }, 201) })
    const err = await connect(1, { a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 }, via: null }).catch(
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
  void connect(1, { a, b: a, via: { item_id: 1, definition_id: 2, x: 0, y: 0 } })
  // @ts-expect-error definition_id だけで、位置が無い
  void connect(1, { a, b: a, via: { definition_id: 2 } })
  // @ts-expect-error swap に両方
  void swapCable(1, { item_id: 1, definition_id: 2 })
  // @ts-expect-error cable_length_cm が無い
  void updateItem(1, { name: 'x' })
}
void typeChecks
