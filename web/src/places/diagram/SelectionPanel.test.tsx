import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi, summaryOf } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { toDiagram, type Selection } from './model'
import SelectionPanel from './SelectionPanel'
import { SWAPPED_BUT_OFF_TEXT } from './useDiagramActions'

// 1 PC、2 モニター、3 予備の PC、4 ケーブル（1 と 2 のあいだ。線 k4）、5 と 6 は空いているケーブル（箱）。
// 結線 1、2 はケーブル 4 をはさむ。結線 3 は直接（予備の PC の LAN − モニターの USB-C。線 c3）
const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [
    itemOf(),
    itemOf({ id: 2, definition_id: 2 }),
    itemOf({ id: 3, name: '予備の PC' }),
    itemOf({ id: 4, definition_id: 3 }),
    itemOf({ id: 5, definition_id: 3 }),
    itemOf({ id: 6, definition_id: 3, name: '短いの', cable_length_cm: 50 }),
  ],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 } }),
  ],
})
const ok = () => json({ ok: true })
const itemBody = (body: unknown) => json({ item: { ...itemOf(), ...(body as object) } })

function renderPanel(selection: Selection, handlers: Record<string, (body: unknown) => Response | Promise<Response>> = {}) {
  const calls = stubApi({ 'GET /api/definitions': () => json({ definitions: [] }), ...handlers })
  const onClose = vi.fn()
  const { boxes, lines } = toDiagram(graph, 1)
  const r = renderWithActions(graph, (actions) => (
    <SelectionPanel graph={graph} boxes={boxes} lines={lines} selection={selection} actions={actions} onClose={onClose} />
  ))
  const sent = (key: string) => calls.filter((c) => c.key === key)
  return { ...r, calls, sent, onClose }
}

describe('SelectionPanel：箱', () => {
  test('「この図から外す」の説明は、ボタンの上（ボタンと一緒に目に入る）', () => {
    renderPanel({ type: 'item', itemId: 1 })
    const button = screen.getByRole('button', { name: 'この図から外す' })
    const note = screen.getByText('図から外しても、実物と結線は消えません（ほかの図と配置図に残ります）')
    expect(button).toHaveAccessibleDescription(note.textContent ?? '')
    expect(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('機器：名前を変える（長さの欄は無い）。両方のキーを送る', async () => {
    const r = renderPanel({ type: 'item', itemId: 1 }, { 'PUT /api/items/1': itemBody })
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading')).toHaveTextContent('機器: メーカー PC-1 パソコン')
    expect(within(panel).queryByRole('textbox', { name: '長さ（cm）' })).not.toBeInTheDocument()
    await r.user.type(within(panel).getByRole('textbox', { name: '名前' }), '書斎の PC')
    await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(r.sent('PUT /api/items/1')).toHaveLength(1))
    expect(r.sent('PUT /api/items/1')[0].body).toEqual({ name: '書斎の PC', cable_length_cm: null })
    expect(within(panel).getByRole('link', { name: '定義を見る' })).toHaveAttribute('href', '/definitions/1')
  })

  test('「実物を消す」→ 結線の本数を示して確かめる → 消す', async () => {
    const r = renderPanel({ type: 'item', itemId: 1 }, { 'DELETE /api/items/1': ok })
    await r.user.click(screen.getByRole('button', { name: '実物を消す' }))
    expect(screen.getByText('この実物の結線 1 本も消えます（すべての図から消えます）')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.sent('DELETE /api/items/1')).toHaveLength(1))
    await waitFor(() => expect(r.onClose).toHaveBeenCalled())
  })

  test('つながっていない実物を消すときは「この実物を消します」', async () => {
    const r = renderPanel({ type: 'item', itemId: 5 })
    await r.user.click(screen.getByRole('button', { name: '実物を消す' }))
    expect(screen.getByText('この実物を消します（すべての図から消えます）')).toBeInTheDocument()
  })

  test('ケーブルの箱：長さ（小数 1 桁）を送る。空は null。数でなければ送らない', async () => {
    const r = renderPanel({ type: 'item', itemId: 5 }, { 'PUT /api/items/5': itemBody })
    const length = screen.getByRole('textbox', { name: '長さ（cm）' })
    await r.user.type(length, 'abc')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(length).toHaveAccessibleDescription(expect.stringContaining('数字で入れてください'))
    expect(r.sent('PUT /api/items/5')).toHaveLength(0)
    await r.user.clear(length)
    await r.user.type(length, '200.5')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(r.sent('PUT /api/items/5')).toHaveLength(1))
    expect(r.sent('PUT /api/items/5')[0].body).toEqual({ name: null, cable_length_cm: 200.5 })
  })
})

test('ItemForm：欄の無い 422（item）も、パネルの中に出す', async () => {
  const r = renderPanel({ type: 'item', itemId: 1 }, { 'PUT /api/items/1': () => failure(422, 'VALIDATION', { item: '実物の誤り' }) })
  await r.user.click(screen.getByRole('button', { name: '保存する' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('実物の誤り')
})

describe('SelectionPanel：ケーブルの線', () => {
  test('長さ、替える、外す、ケーブルごと消す', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      {
        'PUT /api/items/4': itemBody,
        'POST /api/items/4/swap': () => json({ connections: [], item: null, definition: null }),
        'DELETE /api/connections/1': ok,
        'DELETE /api/connections/2': ok,
        'DELETE /api/items/4': ok,
      },
    )
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading')).toHaveTextContent('ケーブル: HDMI ケーブル（150 cm）')
    expect(within(panel).queryByRole('textbox', { name: '名前' })).not.toBeInTheDocument()
    // 長さ（名前は、いまの値のまま送る）
    await r.user.type(within(panel).getByRole('textbox', { name: '長さ（cm）' }), '300')
    await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(r.sent('PUT /api/items/4')).toHaveLength(1))
    expect(r.sent('PUT /api/items/4')[0].body).toEqual({ name: null, cable_length_cm: 300 })
    // 替える：選び方は、はさむときと同じ
    await r.user.click(within(panel).getByRole('button', { name: 'ケーブルを替える' }))
    await r.user.click(await within(panel).findByRole('button', { name: '短いの（50 cm）' }))
    await waitFor(() => expect(r.sent('POST /api/items/4/swap')).toHaveLength(1))
    expect(r.sent('POST /api/items/4/swap')[0].body).toEqual({ item_id: 6 })
    // 外す：2 つの結線を消す（ケーブルは残す）
    await r.user.click(within(panel).getByRole('button', { name: '外す（ケーブルは残す）' }))
    await waitFor(() => expect(r.sent('DELETE /api/connections/2')).toHaveLength(1))
    expect(r.sent('DELETE /api/connections/1')).toHaveLength(1)
    expect(r.sent('DELETE /api/items/4')).toHaveLength(0)
    // ケーブルごと消す
    await r.user.click(within(panel).getByRole('button', { name: 'ケーブルごと消す' }))
    expect(within(panel).getByText('このケーブルと、その結線 2 本が消えます')).toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.sent('DELETE /api/items/4')).toHaveLength(1))
  })
})

describe('SelectionPanel：ケーブルを定義から替える', () => {
  test('替わりに作ったケーブルを、開いている図に、元のケーブルと同じ位置で載せる（片方を外して箱になったとき、この図に出るように）', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      {
        'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 })] }),
        'POST /api/items/4/swap': () =>
          json({ connections: [], item: itemOf({ id: 9, definition_id: 3 }), definition: cableDefinition() }),
        'POST /api/diagrams/1/items': ok,
      },
    )
    const panel = screen.getByRole('region', { name: '選んだもの' })
    await r.user.click(within(panel).getByRole('button', { name: 'ケーブルを替える' }))
    await r.user.click(await within(panel).findByRole('button', { name: 'HDMI ケーブル' }))
    await waitFor(() => expect(r.sent('POST /api/diagrams/1/items')).toHaveLength(1))
    expect(r.sent('POST /api/items/4/swap')[0].body).toEqual({ definition_id: 3 })
    // ケーブル 4 は、図 1 の 4 番目（(900, 0)）
    expect(r.sent('POST /api/diagrams/1/items')[0].body).toEqual({ items: [{ id: 9, x: 900, y: 0 }] })
  })
})

describe('SelectionPanel：ケーブルは替わったが、図に載せるのだけ失敗した', () => {
  const swapped = () => json({ connections: [], item: itemOf({ id: 9, definition_id: 3 }), definition: cableDefinition() })
  const definitions = () =>
    json({ definitions: [summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 })] })

  async function swap(r: ReturnType<typeof renderPanel>) {
    const panel = screen.getByRole('region', { name: '選んだもの' })
    await r.user.click(within(panel).getByRole('button', { name: 'ケーブルを替える' }))
    await r.user.click(await within(panel).findByRole('button', { name: 'HDMI ケーブル' }))
    await waitFor(() => expect(r.sent('POST /api/diagrams/1/items')).toHaveLength(1))
  }

  test('載せるのが 500 → 替えたものとして取り直し、ページに別の文。替えるのに失敗した文は出さない', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      { 'GET /api/definitions': definitions, 'POST /api/items/4/swap': swapped, 'POST /api/diagrams/1/items': () => failure(500, 'INTERNAL') },
    )
    await swap(r)
    await waitFor(() => expect(r.refresh).toHaveBeenCalled())
    expect(screen.getByRole('status', { name: 'ページの誤り' })).toHaveTextContent(SWAPPED_BUT_OFF_TEXT)
    expect(screen.getByRole('region', { name: '選んだもの' })).not.toHaveTextContent('サーバ')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(r.recheck).not.toHaveBeenCalled()
  })

  test('載せるのが 404（図が消されていた）→ 確かめ直し（recheck）', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      { 'GET /api/definitions': definitions, 'POST /api/items/4/swap': swapped, 'POST /api/diagrams/1/items': () => failure(404, 'NOT_FOUND') },
    )
    await swap(r)
    await waitFor(() => expect(r.recheck).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('SelectionPanel：直接の線', () => {
  test('「線を消す」だけ', async () => {
    const r = renderPanel({ type: 'line', key: 'c3' }, { 'DELETE /api/connections/3': ok })
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'ケーブルを替える' })).not.toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '線を消す' }))
    await waitFor(() => expect(r.sent('DELETE /api/connections/3')).toHaveLength(1))
  })

  test('選ぶのをやめる → onClose', async () => {
    const r = renderPanel({ type: 'line', key: 'c3' })
    await r.user.click(screen.getByRole('button', { name: '選ぶのをやめる' }))
    expect(r.onClose).toHaveBeenCalled()
  })
})
