import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import { definitionKeys } from '../../definitions/api'
import type { Graph, GraphDefinition } from '../types'
import { placeKeys } from '../keys'
import { toDiagram } from './model'
import { GENDER_NOTICE } from './notices'
import { JOINED_KEPT_TEXT, LINE_SHIFT_FAILED_TEXT, REPLUGGED_TEXT, TOO_MANY_ITEMS_TEXT, TOO_MANY_JOIN_TEXT, useDiagramActions, type DiagramActions } from './useDiagramActions'
import type { Family } from '../families'
import { NOT_FOUND_TEXT } from '../outcome'
import { useState } from 'react'

// 1 PC、2 モニター、3 予備の PC、4 ケーブル（1 と 2 のあいだ。線 k4）、5 空いているケーブル。
// 結線 1、2 はケーブル 4 をはさむ。結線 3 は直接（予備の PC の LAN − モニターの USB-C。線 c3）
const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3 }), itemOf({ id: 4, definition_id: 3 }), itemOf({ id: 5, definition_id: 3 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 } }),
  ],
})
const { lines } = toDiagram(graph, 1)
const cableLine = () => lines.find((l) => l.key === 'k4')!
const directLine = () => lines.find((l) => l.key === 'c3')!

// g：はじめの graph。only：種類で絞っている仲間。setGraph で、取り直した後の graph に替えられる
function renderActions(handlers: Record<string, (body: unknown) => Response | Promise<Response>>, g: Graph = graph, only: Family | null = null) {
  const calls = stubApi(handlers)
  const refresh = vi.fn()
  const recheck = vi.fn()
  const ref: { current: DiagramActions | null } = { current: null }
  const setter: { current: (g: Graph) => void } = { current: () => {} }
  function Harness() {
    const [current, setCurrent] = useState(g)
    setter.current = setCurrent
    const actions = useDiagramActions(1, 1, current, refresh, recheck, only)
    ref.current = actions
    return (
      <>
        <output aria-label="知らせ">{actions.notice.map((n) => n.text).join('\n')}</output>
        <output aria-label="知らせの種類">{actions.notice.map((n) => n.kind).join(',')}</output>
        <output aria-label="ページの誤り">{actions.message ?? ''}</output>
        <output aria-label="つないだ">{JSON.stringify(actions.joined)}</output>
      </>
    )
  }
  const r = renderWithProviders(<Harness />, { me: signedIn })
  const actions = () => {
    if (!ref.current) throw new Error('描かれていません')
    return ref.current
  }
  const sent = (key: string) => calls.filter((c) => c.key === key)
  const setGraph = (next: Graph) => act(() => setter.current(next))
  return { ...r, calls, sent, refresh, recheck, actions, setGraph }
}

const notices = () => screen.getByRole('status', { name: '知らせ' })
const kinds = () => screen.getByRole('status', { name: '知らせの種類' })
const pageError = () => screen.getByRole('status', { name: 'ページの誤り' })
const joined = () => screen.getByRole('status', { name: 'つないだ' })
const ends = { a: { item_id: 1, port_id: 12 }, b: { item_id: 3, port_id: 12 } }

describe('useDiagramActions：つなぐ（いつも自動）', () => {
  test('via は auto と、ケーブルを置く位置。図の id も送る。ケーブルが入ると「（題名） をはさんでつなぎました」。つないだ結線の id を持つ', async () => {
    const r = renderActions({
      'POST /api/places/1/connections': () =>
        json(
          {
            connections: [
              connectionOf({ id: 8, a: ends.a, b: { item_id: 9, port_id: 31 } }),
              connectionOf({ id: 9, a: { item_id: 9, port_id: 32 }, b: ends.b }),
            ],
            item: itemOf({ id: 9, definition_id: 3 }),
            definition: cableDefinition(),
          },
          201,
        ),
    })
    const invalidate = vi.spyOn(r.client, 'invalidateQueries')
    let outcome
    await act(async () => {
      outcome = await r.actions().connect(ends, { x: 150, y: 40 })
    })
    expect(outcome).toEqual({ ok: true })
    expect(r.sent('POST /api/places/1/connections')[0].body).toEqual({
      diagram_id: 1,
      a: ends.a,
      b: ends.b,
      via: { auto: true, x: 150, y: 40 },
    })
    expect(notices()).toHaveTextContent('HDMI ケーブル をはさんでつなぎました')
    // うまくいった知らせ（警告と分ける）
    expect(kinds()).toHaveTextContent(/^info$/)
    expect(joined()).toHaveTextContent('[8,9]')
    expect(r.refresh).toHaveBeenCalled()
    // 汎用のケーブルの写しが、自分の定義に増えることがある（ケーブルを選ぶ一覧、定義の画面を古いままにしない）
    expect(invalidate).toHaveBeenCalledWith({ queryKey: definitionKeys.all })
    act(() => r.actions().clearJoined())
    expect(joined()).toHaveTextContent('null')
  })

  test('ケーブルが入らず、警告も無い → 知らせは出ない', async () => {
    const r = renderActions({
      'POST /api/places/1/connections': () => json({ connections: [connectionOf({ id: 8, ...ends })], item: null, definition: null }, 201),
    })
    await act(async () => {
      await r.actions().connect(ends, { x: 0, y: 0 })
    })
    expect(notices()).toBeEmptyDOMElement()
    expect(joined()).toHaveTextContent('[8]')
  })

  test('警告つきの直接 → これまでの文', async () => {
    const r = renderActions({
      'POST /api/places/1/connections': () =>
        json({ connections: [connectionOf({ id: 8, ...ends, warning: 'gender' })], item: null, definition: null }, 201),
    })
    await act(async () => {
      await r.actions().connect(ends, { x: 0, y: 0 })
    })
    expect(notices()).toHaveTextContent(GENDER_NOTICE)
    expect(kinds()).toHaveTextContent(/^warning$/)
  })

  test('同じ実物で合うケーブルが無い（422）→ サーバの文を、ページの知らせの場所に。つないだ id は持たない', async () => {
    const text = '合う汎用のケーブルがありません。線を引かずに、自分のケーブルを置いてからつないでください'
    const r = renderActions({ 'POST /api/places/1/connections': () => failure(422, 'VALIDATION', { b: text }) })
    let outcome
    await act(async () => {
      outcome = await r.actions().connect({ a: { item_id: 1, port_id: 11 }, b: { item_id: 1, port_id: 12 } }, { x: 0, y: 0 })
    })
    expect(outcome).toMatchObject({ ok: false })
    expect(pageError()).toHaveTextContent(text)
    expect(joined()).toHaveTextContent('null')
  })

  test('409 TOO_MANY → 実物と定義の、どちらの上限にも当てはまる 1 つの文（画面からは、どちらか分からない）', async () => {
    expect(TOO_MANY_JOIN_TEXT).toBe('実物（1 つの場所に 300 個まで）か、定義（500 個まで）が上限です。どちらかを減らしてから、もう一度つないでください')
    const r = renderActions({ 'POST /api/places/1/connections': () => failure(409, 'TOO_MANY') })
    await act(async () => {
      await r.actions().connect(ends, { x: 0, y: 0 })
    })
    expect(pageError()).toHaveTextContent(TOO_MANY_JOIN_TEXT)
    r.unmount()
    // 実物が 300 個の場所でも、同じ文
    const many = graphOf({ items: Array.from({ length: 300 }, (_, i) => itemOf({ id: i + 1 })) })
    const r2 = renderActions({ 'POST /api/places/1/connections': () => failure(409, 'TOO_MANY') }, many)
    await act(async () => {
      await r2.actions().connect(ends, { x: 0, y: 0 })
    })
    expect(pageError()).toHaveTextContent(TOO_MANY_JOIN_TEXT)
  })

  test('「ケーブルをはさむ」の 409 TOO_MANY は、これまでの実物の文（写しは作らないので、実物の上限だけ）', async () => {
    const r = renderActions({ 'POST /api/connections/3/via': () => failure(409, 'TOO_MANY') })
    let outcome
    await act(async () => {
      outcome = await r.actions().insertCable(directLine(), { definition_id: 3 }, { x: 0, y: 0 })
    })
    expect(outcome).toMatchObject({ ok: false, top: TOO_MANY_ITEMS_TEXT })
    expect(TOO_MANY_ITEMS_TEXT).toBe('この場所の実物は 300 個までです')
  })

  test('409 PORT_TAKEN → これまでの文（取り直す）', async () => {
    const r = renderActions({ 'POST /api/places/1/connections': () => failure(409, 'PORT_TAKEN') })
    await act(async () => {
      await r.actions().connect(ends, { x: 0, y: 0 })
    })
    expect(pageError()).toHaveTextContent('そのポートは、すでにつながっています')
    expect(r.refresh).toHaveBeenCalled()
  })

  test('つないだ線を選ばなかったとき（書きかけがある）は、clearJoined(true) で、そのことを知らせる', async () => {
    const r = renderActions({
      'POST /api/places/1/connections': () => json({ connections: [connectionOf({ id: 8, ...ends })], item: null, definition: null }, 201),
    })
    await act(async () => {
      await r.actions().connect(ends, { x: 0, y: 0 })
    })
    act(() => r.actions().clearJoined(true))
    expect(joined()).toHaveTextContent('null')
    expect(notices()).toHaveTextContent(JOINED_KEPT_TEXT)
    expect(kinds()).toHaveTextContent(/^info$/)
  })
})

describe('useDiagramActions：直接つなぐに変える、ケーブルをはさむ', () => {
  test('bypass：ケーブルの実物の id で送る。警告があれば、これまでの文', async () => {
    const r = renderActions({
      'POST /api/items/4/bypass': () =>
        json({ connections: [connectionOf({ id: 51, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 }, warning: 'gender' })], removed_item_id: 4 }),
    })
    let outcome
    await act(async () => {
      outcome = await r.actions().bypass(cableLine())
    })
    expect(outcome).toEqual({ ok: true })
    expect(r.sent('POST /api/items/4/bypass')).toHaveLength(1)
    expect(notices()).toHaveTextContent(GENDER_NOTICE)
    expect(r.refresh).toHaveBeenCalled()
  })

  test('bypass：種類で絞っている間に、直接の線がいまの絞り込みで見えなくなるときは、取り直した後に「表示されません」', async () => {
    const direct = connectionOf({ id: 51, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 } })
    const r = renderActions({ 'POST /api/items/4/bypass': () => json({ connections: [direct], removed_item_id: 4 }) }, graph, 'video')
    await act(async () => {
      await r.actions().bypass(cableLine())
    })
    // 取り直すまでは出さない
    expect(notices()).not.toHaveTextContent('表示されません')
    // 取り直した graph では、両端の端子が映像の仲間でなくなっていた（ほかの画面で定義が直された）
    const rj45 = (d: GraphDefinition, portId: number) => ({ ...d, ports: d.ports.map((p) => (p.id === portId ? { ...p, shape: 'rj45' } : p)) })
    r.setGraph({
      ...graph,
      definitions: [rj45(graphDefinitionOf(), 11), rj45(monitorDefinition(), 21), cableDefinition()],
      items: graph.items.filter((i) => i.id !== 4),
      connections: [direct, graph.connections[2]],
    })
    expect(notices()).toHaveTextContent('つなぎました。いまの絞り込み（映像）では表示されません')
  })

  test('bypass：直接の線には送らない', async () => {
    const r = renderActions({})
    await act(async () => {
      await r.actions().bypass(directLine())
    })
    expect(r.calls.filter((c) => c.key.startsWith('POST'))).toHaveLength(0)
  })

  test('insertCable：定義から作るときは、位置と図の id。置いてあるケーブルは、その id。ケーブルが入った知らせ', async () => {
    const r = renderActions({
      'POST /api/connections/3/via': () =>
        json(
          {
            connections: [
              connectionOf({ id: 61, a: { item_id: 3, port_id: 12 }, b: { item_id: 9, port_id: 31 } }),
              connectionOf({ id: 62, a: { item_id: 9, port_id: 32 }, b: { item_id: 2, port_id: 22 } }),
            ],
            item: itemOf({ id: 9, definition_id: 3 }),
            definition: cableDefinition(),
          },
          201,
        ),
    })
    await act(async () => {
      await r.actions().insertCable(directLine(), { definition_id: 3 }, { x: 150, y: 40 })
    })
    expect(r.sent('POST /api/connections/3/via')[0].body).toEqual({ definition_id: 3, x: 150, y: 40, diagram_id: 1 })
    expect(notices()).toHaveTextContent('HDMI ケーブル をはさんでつなぎました')
    await act(async () => {
      await r.actions().insertCable(directLine(), { item_id: 5 }, { x: 150, y: 40 })
    })
    await waitFor(() => expect(r.sent('POST /api/connections/3/via')).toHaveLength(2))
    expect(r.sent('POST /api/connections/3/via')[1].body).toEqual({ item_id: 5, diagram_id: 1 })
  })
})

describe('定義から載せる（addItem）の失敗', () => {
  test('422 の欄が definition_id（別のタブで定義が消されていた）なら、欄の文を返し、自分の定義の一覧を取り直す', async () => {
    const r = renderActions({
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { definition_id: 'その定義は見つかりません' }),
    })
    r.client.setQueryData(definitionKeys.mine(), [])
    let outcome: unknown = null
    await act(async () => {
      outcome = await r.actions().addItem({ definition_id: 7, x: 0, y: 0 })
    })
    expect(outcome).toMatchObject({ ok: false, fields: { definition_id: 'その定義は見つかりません' } })
    await waitFor(() => expect(r.client.getQueryState(definitionKeys.mine())?.isInvalidated).toBe(true))
  })

  test('ほかの欄の 422 では、自分の定義の一覧を取り直さない', async () => {
    const r = renderActions({
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { name: '名前は 100 文字までです' }),
    })
    r.client.setQueryData(definitionKeys.mine(), [])
    await act(async () => {
      await r.actions().addItem({ definition_id: 7, x: 0, y: 0 })
    })
    expect(r.client.getQueryState(definitionKeys.mine())?.isInvalidated).toBe(false)
  })
})

describe('useDiagramActions：挿し直す（replug）', () => {
  const moveOk = (id: number, a: { item_id: number; port_id: number }, b: { item_id: number; port_id: number }, warning: 'gender' | null = null) => () =>
    json({ connections: [connectionOf({ id, a, b, warning })], item: null, definition: null })

  test('直接の線：その結線の id で、from は動かす端、to は挿す先。「挿し直しました」（info）。新しい結線の id を持つ（線を選び直す）', async () => {
    const line = directLine()
    const to = { item_id: 1, port_id: 12 }
    const r = renderActions({ 'POST /api/connections/3/move': moveOk(70, line.from, to) })
    let outcome
    await act(async () => {
      outcome = await r.actions().replug(line, 'to', to)
    })
    expect(outcome).toEqual({ ok: true })
    expect(r.sent('POST /api/connections/3/move')[0].body).toEqual({ from: line.to, to })
    expect(REPLUGGED_TEXT).toBe('挿し直しました')
    expect(notices()).toHaveTextContent(/^挿し直しました$/)
    expect(kinds()).toHaveTextContent(/^info$/)
    expect(joined()).toHaveTextContent('[70]')
    expect(r.refresh).toHaveBeenCalled()
  })

  test('ケーブルの線：from の側は 1 つ目の結線、to の側は 2 つ目の結線を替える', async () => {
    const line = cableLine()
    const r = renderActions({
      'POST /api/connections/1/move': moveOk(71, { item_id: 3, port_id: 11 }, { item_id: 4, port_id: 31 }),
      'POST /api/connections/2/move': moveOk(72, { item_id: 4, port_id: 32 }, { item_id: 1, port_id: 12 }),
    })
    await act(async () => {
      await r.actions().replug(line, 'from', { item_id: 3, port_id: 11 })
    })
    expect(r.sent('POST /api/connections/1/move')[0].body).toEqual({ from: line.from, to: { item_id: 3, port_id: 11 } })
    expect(joined()).toHaveTextContent('[71]')
    await act(async () => {
      await r.actions().replug(line, 'to', { item_id: 1, port_id: 12 })
    })
    expect(r.sent('POST /api/connections/2/move')[0].body).toEqual({ from: line.to, to: { item_id: 1, port_id: 12 } })
    expect(joined()).toHaveTextContent('[72]')
  })

  test('警告つき → 「挿し直しました」に続けて、つないだときと同じ警告', async () => {
    const line = directLine()
    const to = { item_id: 1, port_id: 12 }
    const r = renderActions({ 'POST /api/connections/3/move': moveOk(70, line.from, to, 'gender') })
    await act(async () => {
      await r.actions().replug(line, 'to', to)
    })
    expect(notices()).toHaveTextContent(`挿し直しました ${GENDER_NOTICE}`)
    expect(kinds()).toHaveTextContent(/^info,warning$/)
  })

  test('種類で絞っている中で挿し直して、線がいまの絞り込みで見えないときは、取り直した後に「挿し直しました。いまの絞り込み（…）では表示されません」の 1 つの文', async () => {
    const line = directLine()
    const to = { item_id: 1, port_id: 12 }
    const moved = connectionOf({ id: 70, a: line.from, b: to })
    const r = renderActions({ 'POST /api/connections/3/move': () => json({ connections: [moved], item: null, definition: null }) }, graph, 'usb')
    await act(async () => {
      await r.actions().replug(line, 'to', to)
    })
    // 取り直すまでは、「挿し直しました」だけ
    expect(notices()).toHaveTextContent(/^挿し直しました$/)
    r.setGraph({ ...graph, connections: [graph.connections[0], graph.connections[1], moved] })
    expect(notices()).toHaveTextContent(/^挿し直しました。いまの絞り込み（USB）では表示されません$/)
    expect(kinds()).toHaveTextContent(/^info$/)
  })

  test('409 PORT_TAKEN → つなぐと同じ文。取り直す', async () => {
    const r = renderActions({ 'POST /api/connections/3/move': () => failure(409, 'PORT_TAKEN') })
    let outcome
    await act(async () => {
      outcome = await r.actions().replug(directLine(), 'to', { item_id: 1, port_id: 12 })
    })
    expect(outcome).toMatchObject({ ok: false, closed: true })
    expect(pageError()).toHaveTextContent('そのポートは、すでにつながっています')
    expect(r.refresh).toHaveBeenCalled()
    expect(joined()).toHaveTextContent('null')
  })

  test('404（結線が、ほかの画面で先に消されていた）→ つなぐと同じ文。図を取り直す', async () => {
    const r = renderActions({ 'POST /api/connections/3/move': () => failure(404, 'NOT_FOUND') })
    let outcome
    await act(async () => {
      outcome = await r.actions().replug(directLine(), 'to', { item_id: 1, port_id: 12 })
    })
    expect(outcome).toMatchObject({ ok: false, closed: true })
    expect(pageError()).toHaveTextContent(NOT_FOUND_TEXT)
    expect(r.recheck).toHaveBeenCalled()
  })

  test('422 → サーバの文を、ページの知らせの場所に（つなぐと同じ）', async () => {
    const text = '同じ実物のポートどうしは、直接つなげません'
    const r = renderActions({ 'POST /api/connections/3/move': () => failure(422, 'VALIDATION', { to: text }) })
    await act(async () => {
      await r.actions().replug(directLine(), 'to', { item_id: 3, port_id: 11 })
    })
    expect(pageError()).toHaveTextContent(text)
  })

  test('選び直さなかったとき（書きかけがある）は、clearJoined(true) で、そのことを知らせに足す', async () => {
    const line = directLine()
    const to = { item_id: 1, port_id: 12 }
    const r = renderActions({ 'POST /api/connections/3/move': moveOk(70, line.from, to) })
    await act(async () => {
      await r.actions().replug(line, 'to', to)
    })
    act(() => r.actions().clearJoined(true))
    expect(joined()).toHaveTextContent('null')
    expect(notices()).toHaveTextContent(`挿し直しました ${JOINED_KEPT_TEXT}`)
  })
})

describe('useDiagramActions：線のずれ（shiftLine）', () => {
  const lineRows = (r: ReturnType<typeof renderActions>) => r.client.getQueryData<Graph>(placeKeys.graph(1))?.diagram_lines
  // 応答を、テストが決めた時に返す
  function deferred() {
    let resolve: (r: Response) => void = () => {}
    const promise = new Promise<Response>((res) => (resolve = res))
    return { promise, resolve }
  }

  test('PUT /diagrams/{id}/lines に、線の 1 つ目の結線と dx を送る。応答の前に、控えが替わる', async () => {
    const reply = deferred()
    const r = renderActions({ 'PUT /api/diagrams/1/lines': () => reply.promise })
    r.client.setQueryData(placeKeys.graph(1), graph)
    let done: Promise<unknown> = Promise.resolve()
    act(() => {
      done = r.actions().shiftLine(directLine(), 16)
    })
    await waitFor(() => expect(lineRows(r)).toEqual([{ diagram_id: 1, connection_id: 3, dx: 16 }]))
    expect(r.sent('PUT /api/diagrams/1/lines').map((c) => c.body)).toEqual([{ lines: [{ connection_id: 3, dx: 16 }] }])
    let outcome
    await act(async () => {
      reply.resolve(json({ ok: true }))
      outcome = await done
    })
    expect(outcome).toEqual({ ok: true })
    expect(lineRows(r)).toEqual([{ diagram_id: 1, connection_id: 3, dx: 16 }])
  })

  test('続けて 2 回保存すると、2 回目は、1 回目の応答の後に送る（順に送る）', async () => {
    const reply = deferred()
    const r = renderActions({
      'PUT /api/diagrams/1/lines': () => (r.sent('PUT /api/diagrams/1/lines').length === 1 ? reply.promise : json({ ok: true })),
    })
    r.client.setQueryData(placeKeys.graph(1), graph)
    let first: Promise<unknown> = Promise.resolve()
    let second: Promise<unknown> = Promise.resolve()
    act(() => {
      first = r.actions().shiftLine(directLine(), 16)
    })
    await waitFor(() => expect(r.sent('PUT /api/diagrams/1/lines')).toHaveLength(1))
    act(() => {
      second = r.actions().shiftLine(directLine(), 24)
    })
    await act(() => new Promise((res) => setTimeout(res, 20)))
    expect(r.sent('PUT /api/diagrams/1/lines')).toHaveLength(1)
    await act(async () => {
      reply.resolve(json({ ok: true }))
      await Promise.all([first, second])
    })
    expect(r.sent('PUT /api/diagrams/1/lines').map((c) => c.body)).toEqual([{ lines: [{ connection_id: 3, dx: 16 }] }, { lines: [{ connection_id: 3, dx: 24 }] }])
    expect(lineRows(r)).toEqual([{ diagram_id: 1, connection_id: 3, dx: 24 }])
  })

  test('ケーブルの線：1 つ目の結線で送る。2 つ目の結線に行があれば、同じ本文で dx 0 にして消す（控えからも）', async () => {
    const r = renderActions({ 'PUT /api/diagrams/1/lines': () => json({ ok: true }) })
    r.client.setQueryData(placeKeys.graph(1), { ...graph, diagram_lines: [{ diagram_id: 1, connection_id: 2, dx: 40 }] })
    const line = { ...cableLine(), shift: 40 }
    await act(async () => {
      await r.actions().shiftLine(line, -8)
    })
    expect(r.sent('PUT /api/diagrams/1/lines').map((c) => c.body)).toEqual([
      {
        lines: [
          { connection_id: 1, dx: -8 },
          { connection_id: 2, dx: 0 },
        ],
      },
    ])
    expect(lineRows(r)).toEqual([{ diagram_id: 1, connection_id: 1, dx: -8 }])
  })

  test('2 つ目の結線に行が無ければ、送らない。0 は、行を消す', async () => {
    const r = renderActions({ 'PUT /api/diagrams/1/lines': () => json({ ok: true }) })
    r.client.setQueryData(placeKeys.graph(1), { ...graph, diagram_lines: [{ diagram_id: 1, connection_id: 1, dx: 24 }, { diagram_id: 2, connection_id: 1, dx: 8 }] })
    await act(async () => {
      await r.actions().shiftLine(cableLine(), 0)
    })
    expect(r.sent('PUT /api/diagrams/1/lines').map((c) => c.body)).toEqual([{ lines: [{ connection_id: 1, dx: 0 }] }])
    // ほかの図の行は残す
    expect(lineRows(r)).toEqual([{ diagram_id: 2, connection_id: 1, dx: 8 }])
  })

  test('−2000〜2000 に収め、整数に丸める', async () => {
    const r = renderActions({ 'PUT /api/diagrams/1/lines': () => json({ ok: true }) })
    await act(async () => {
      await r.actions().shiftLine(directLine(), 2500)
      await r.actions().shiftLine(directLine(), -2500)
      await r.actions().shiftLine(directLine(), 7.6)
    })
    expect(r.sent('PUT /api/diagrams/1/lines').map((c) => c.body)).toEqual([
      { lines: [{ connection_id: 3, dx: 2000 }] },
      { lines: [{ connection_id: 3, dx: -2000 }] },
      { lines: [{ connection_id: 3, dx: 8 }] },
    ])
  })

  test('失敗したら、控えを元に戻し、ページに「線の位置を保存できませんでした」。図を確かめ直す', async () => {
    const r = renderActions({ 'PUT /api/diagrams/1/lines': () => failure(422, 'VALIDATION', { lines: 'x' }) })
    const before = [{ diagram_id: 1, connection_id: 3, dx: 24 }]
    r.client.setQueryData(placeKeys.graph(1), { ...graph, diagram_lines: before })
    let outcome
    await act(async () => {
      outcome = await r.actions().shiftLine({ ...directLine(), shift: 24 }, 48)
    })
    expect(outcome).toMatchObject({ ok: false, closed: true })
    expect(lineRows(r)).toEqual(before)
    expect(pageError()).toHaveTextContent(LINE_SHIFT_FAILED_TEXT)
    expect(LINE_SHIFT_FAILED_TEXT).toBe('線の位置を保存できませんでした')
    expect(r.recheck).toHaveBeenCalled()
  })
})
