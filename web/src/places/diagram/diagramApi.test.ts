import { describe, expect, test } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import { json, stubApi } from '../../test/definitions'
import { graphOf, onDiagram } from '../../test/places'
import { placeKeys } from '../keys'
import {
  afterDiagramDeleted,
  afterDiagramSaved,
  createDiagram,
  deleteDiagram,
  putOnDiagram,
  renameDiagram,
  saveDiagramLayout,
  saveLineShift,
  takeOffDiagram,
} from './diagramApi'

const ok = () => json({ ok: true })

describe('結線図の API', () => {
  test('作る・名前を変える（応答は {diagram} で包む）、消す', async () => {
    const calls = stubApi({
      'POST /api/places/1/diagrams': () => json({ diagram: { id: 7, name: '居間' } }, 201),
      'PUT /api/diagrams/7': () => json({ diagram: { id: 7, name: 'テレビ' } }),
      'DELETE /api/diagrams/7': ok,
    })
    expect(await createDiagram(1, '居間')).toEqual({ id: 7, name: '居間' })
    expect(await renameDiagram(7, 'テレビ')).toEqual({ id: 7, name: 'テレビ' })
    await deleteDiagram(7)
    expect(calls.map((c) => [c.key, c.body])).toEqual([
      ['POST /api/places/1/diagrams', { name: '居間' }],
      ['PUT /api/diagrams/7', { name: 'テレビ' }],
      ['DELETE /api/diagrams/7', undefined],
    ])
  })

  test('載せる、外す、位置の保存（本文は id、x、y だけ）', async () => {
    const calls = stubApi({
      'POST /api/diagrams/7/items': ok,
      'DELETE /api/diagrams/7/items/9': ok,
      'PUT /api/diagrams/7/layout': ok,
    })
    const extra = { id: 9, x: 1, y: 2, name: '余計' }
    await putOnDiagram(7, [extra])
    await takeOffDiagram(7, 9)
    await saveDiagramLayout(7, [extra])
    expect(calls.map((c) => [c.key, c.body])).toEqual([
      ['POST /api/diagrams/7/items', { items: [{ id: 9, x: 1, y: 2 }] }],
      ['DELETE /api/diagrams/7/items/9', undefined],
      ['PUT /api/diagrams/7/layout', { items: [{ id: 9, x: 1, y: 2 }] }],
    ])
  })

  test('作った・変えた後は graph の図を足す・差し替える。消した後は、図と、載っていた行と、線のずれを除く', () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf()) })
    const client = createQueryClient()
    const key = placeKeys.graph(1)
    const lineRows = [
      { diagram_id: 1, connection_id: 5, dx: 8 },
      { diagram_id: 2, connection_id: 5, dx: -16 },
    ]
    client.setQueryData(key, graphOf({ diagram_items: [onDiagram(1), onDiagram(1, 0, 0, 2), onDiagram(2, 0, 0, 2)], diagram_lines: lineRows }))
    void afterDiagramSaved(client, 1, { id: 2, name: '書斎' })
    void afterDiagramSaved(client, 1, { id: 1, name: '全体（改）' })
    let g = client.getQueryData<ReturnType<typeof graphOf>>(key)
    expect(g?.diagrams).toEqual([
      { id: 1, name: '全体（改）' },
      { id: 2, name: '書斎' },
    ])
    void afterDiagramDeleted(client, 1, 2)
    g = client.getQueryData<ReturnType<typeof graphOf>>(key)
    expect(g?.diagrams.map((d) => d.id)).toEqual([1])
    expect(g?.diagram_items).toEqual([onDiagram(1)])
    // 消えた図の線のずれも除く
    expect(g?.diagram_lines).toEqual([lineRows[0]])
  })

  test('線のずれの保存（本文は lines の 1 行）', async () => {
    const calls = stubApi({ 'PUT /api/diagrams/7/lines': ok })
    await saveLineShift(7, 5, -24)
    expect(calls.map((c) => [c.key, c.body])).toEqual([['PUT /api/diagrams/7/lines', { lines: [{ connection_id: 5, dx: -24 }] }]])
  })
})
