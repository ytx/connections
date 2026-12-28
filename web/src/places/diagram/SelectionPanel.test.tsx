import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi, summaryOf } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram } from '../../test/places'
import type { Family } from '../families'
import type { Graph } from '../types'
import { narrow, toDiagram, type Selection } from './model'
import type { Outcome } from '../outcome'
import SelectionPanel from './SelectionPanel'
import DiagramSelectionTab from './DiagramSelectionTab'
import { createRef } from 'react'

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

function renderPanel(
  selection: Selection,
  handlers: Record<string, (body: unknown) => Response | Promise<Response>> = {},
  g: Graph = graph,
  only: Family | null = null,
) {
  const calls = stubApi({ 'GET /api/definitions': () => json({ definitions: [] }), ...handlers })
  const onClose = vi.fn()
  const onSelect = vi.fn()
  const { boxes, lines, stubs } = narrow(toDiagram(g, 1), only)
  const r = renderWithActions(g, (actions) => (
    <SelectionPanel graph={g} boxes={boxes} lines={lines} stubs={stubs} selection={selection} actions={actions} onClose={onClose} onSelect={onSelect} />
  ))
  const sent = (key: string) => calls.filter((c) => c.key === key)
  return { ...r, calls, sent, onClose, onSelect }
}

describe('SelectionPanel：箱', () => {
  test('見出しの行は見出しだけ（「選ぶのをやめる」のボタンは無い。Esc と、図の空いた所でやめる）。「実物を消す」は、赤いごみ箱と文字', () => {
    renderPanel({ type: 'item', itemId: 1 })
    expect(screen.queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    // 見出しの行は、見出しそのもの（右に並ぶボタンが無い）
    expect(screen.getByRole('heading', { level: 2 })).toHaveClass('selection-panel-head')
    const remove = screen.getByRole('button', { name: '実物を消す' })
    expect(remove).toHaveTextContent('実物を消す')
    expect(remove).toHaveClass('icon-button-danger')
    expect(remove.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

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
    // 見出しは、種類の印（読み上げでは「機器」）と名前
    expect(within(panel).getByRole('heading', { name: '機器 メーカー PC-1 パソコン' })).toHaveTextContent('メーカー PC-1 パソコン')
    expect(within(within(panel).getByRole('heading', { level: 2 })).getByRole('img', { name: '機器' })).toBeInTheDocument()
    expect(within(panel).queryByRole('textbox', { name: '長さ（cm）' })).not.toBeInTheDocument()
    await r.user.type(within(panel).getByRole('textbox', { name: '名前' }), '書斎の PC')
    await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(r.sent('PUT /api/items/1')).toHaveLength(1))
    expect(r.sent('PUT /api/items/1')[0].body).toEqual({ name: '書斎の PC', cable_length_cm: null })
    // 定義の内容のモーダルを開くリンク（いまの URL に ?m=def:{id}）
    expect(within(panel).getByRole('link', { name: '定義を見る' })).toHaveAttribute('href', '/?m=def:1')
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
    expect(within(panel).getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
    expect(within(within(panel).getByRole('heading')).getByRole('img', { name: 'ケーブル' })).toBeInTheDocument()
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

describe('SelectionPanel：直接つなぐに変える', () => {
  const BYPASS_HINT = '汎用のケーブルで、名前も長さも入れていないものは、一緒に消えます。ほかのケーブルは、つながっていない実物として残ります'

  test('ケーブルの線に「直接つなぐに変える」。説明はボタンの上。押すと bypass を送り、終わるとパネルを閉じる', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      {
        'POST /api/items/4/bypass': () =>
          json({ connections: [connectionOf({ id: 51, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 }, warning: 'gender' })], removed_item_id: 4 }),
      },
    )
    const panel = screen.getByRole('region', { name: '選んだもの' })
    const button = within(panel).getByRole('button', { name: '直接つなぐに変える' })
    const note = within(panel).getByText(BYPASS_HINT)
    expect(button).toHaveAccessibleDescription(BYPASS_HINT)
    expect(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await r.user.click(button)
    await waitFor(() => expect(r.onClose).toHaveBeenCalled())
    expect(r.sent('POST /api/items/4/bypass')).toHaveLength(1)
  })

  test('失敗（422）の文は、パネルの中に出し、閉じない', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      { 'POST /api/items/4/bypass': () => failure(422, 'VALIDATION', { item: 'ポートが 2 個で、つながっているケーブルを選んでください' }) },
    )
    await r.user.click(screen.getByRole('button', { name: '直接つなぐに変える' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ポートが 2 個で、つながっているケーブルを選んでください')
    expect(r.onClose).not.toHaveBeenCalled()
  })

  test('両端が同じ実物のケーブルの線には、出さない', () => {
    const same = graphOf({
      definitions: [graphDefinitionOf(), cableDefinition()],
      items: [itemOf(), itemOf({ id: 4, definition_id: 3 })],
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
        connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 1, port_id: 12 } }),
      ],
    })
    renderPanel({ type: 'line', key: 'k4' }, {}, same)
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('button', { name: 'ケーブルを替える' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '直接つなぐに変える' })).not.toBeInTheDocument()
  })
})

describe('SelectionPanel：ケーブルをはさむ', () => {
  test('直接の線に「ケーブルをはさむ」。押すとケーブルを選ぶ一覧。定義を選ぶと、両端の箱の中ほどに置いて insertCable。終わるとパネルを閉じる', async () => {
    const r = renderPanel(
      { type: 'line', key: 'c3' },
      {
        'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 })] }),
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
      },
    )
    const panel = screen.getByRole('region', { name: '選んだもの' })
    const insert = within(panel).getByRole('button', { name: 'ケーブルをはさむ' })
    expect(insert).toHaveAttribute('aria-expanded', 'false')
    await r.user.click(insert)
    expect(insert).toHaveAttribute('aria-expanded', 'true')
    expect(within(panel).getByRole('heading', { name: 'はさむケーブルを選ぶ' })).toBeInTheDocument()
    // 置いてある空いたケーブルも選べる
    expect(await within(panel).findByRole('button', { name: '短いの（50 cm）' })).toBeInTheDocument()
    await r.user.click(await within(panel).findByRole('button', { name: 'HDMI ケーブル' }))
    await waitFor(() => expect(r.onClose).toHaveBeenCalled())
    // 予備の PC（600, 0）とモニター（300, 0）の中ほど
    expect(r.sent('POST /api/connections/3/via')[0].body).toEqual({ definition_id: 3, x: 450, y: 0, diagram_id: 1 })
    expect(screen.getByRole('status', { name: '知らせ' })).toHaveTextContent('HDMI ケーブル をはさんでつなぎました')
  })

  test.each<[string, string, string, string]>([
    ['ケーブルの線', 'k4', 'ケーブルを替える', '替えるケーブルを選ぶ'],
    ['直接の線', 'c3', 'ケーブルをはさむ', 'はさむケーブルを選ぶ'],
  ])('%s：ケーブルを選ぶ欄の中で Esc → 欄だけが閉じ、焦点は開いたボタンへ（選んだまま）', async (_name, key, opener, title) => {
    const r = renderPanel({ type: 'line', key }, {
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 })] }),
    })
    const panel = screen.getByRole('region', { name: '選んだもの' })
    const open = within(panel).getByRole('button', { name: opener })
    await r.user.click(open)
    ;(await within(panel).findByRole('button', { name: 'HDMI ケーブル' })).focus()
    await r.user.keyboard('{Escape}')
    expect(within(panel).queryByRole('heading', { name: title })).not.toBeInTheDocument()
    expect(open).toHaveAttribute('aria-expanded', 'false')
    expect(open).toHaveFocus()
    expect(r.onClose).not.toHaveBeenCalled()
  })

  test('汎用の定義から取り込んだケーブルの定義は、題名の後に「（汎用）」', async () => {
    const r = renderPanel(
      { type: 'line', key: 'c3' },
      {
        'GET /api/definitions': () =>
          json({
            definitions: [
              summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 }),
              summaryOf({ id: 8, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2, source: { id: 90, version: 1, latest_version: 1, has_update: false, generic: true } }),
            ],
          }),
      },
    )
    await r.user.click(screen.getByRole('button', { name: 'ケーブルをはさむ' }))
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(await within(panel).findByRole('button', { name: 'HDMI ケーブル（汎用）' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'HDMI ケーブル' })).toBeInTheDocument()
  })

  test('置いてある空いたケーブルを選ぶと、その id で送る', async () => {
    const r = renderPanel(
      { type: 'line', key: 'c3' },
      { 'POST /api/connections/3/via': () => json({ connections: [], item: null, definition: null }, 201) },
    )
    await r.user.click(screen.getByRole('button', { name: 'ケーブルをはさむ' }))
    await r.user.click(await screen.findByRole('button', { name: '短いの（50 cm）' }))
    await waitFor(() => expect(r.sent('POST /api/connections/3/via')).toHaveLength(1))
    expect(r.sent('POST /api/connections/3/via')[0].body).toEqual({ item_id: 6, diagram_id: 1 })
  })

  test('はさめるケーブルが 0 件（空いたケーブルも、ケーブルの定義も無い）→ 文と、定義の登録へのリンク', async () => {
    const bare = graphOf({
      definitions: [graphDefinitionOf(), monitorDefinition()],
      items: [itemOf({ id: 3 }), itemOf({ id: 2, definition_id: 2 })],
      connections: [connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 } })],
    })
    const r = renderPanel({ type: 'line', key: 'c3' }, {}, bare)
    await r.user.click(screen.getByRole('button', { name: 'ケーブルをはさむ' }))
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(await within(panel).findByText('2 つのポートを持つケーブルの定義がありません')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: '定義を登録する' })).toHaveAttribute('href', '/?m=def-new')
    expect(r.sent('POST /api/connections/3/via')).toHaveLength(0)
  })

  test('ケーブルの線には「ケーブルをはさむ」を出さない', () => {
    renderPanel({ type: 'line', key: 'k4' })
    expect(screen.queryByRole('button', { name: 'ケーブルをはさむ' })).not.toBeInTheDocument()
  })

  test('片側だけつながったケーブルと機器の線には「ケーブルをはさむ」を出さない（「線を消す」は出す）', () => {
    // 予備の PC（3）と、片側だけつながったケーブル（5）の線。どちらの向きでも
    for (const [a, b] of [
      [{ item_id: 3, port_id: 11 }, { item_id: 5, port_id: 31 }],
      [{ item_id: 5, port_id: 31 }, { item_id: 3, port_id: 11 }],
    ]) {
      const oneSided = graphOf({ ...graph, connections: [...graph.connections, connectionOf({ id: 7, a, b })] })
      const { unmount } = renderPanel({ type: 'line', key: 'c7' }, {}, oneSided)
      const panel = screen.getByRole('region', { name: '選んだもの' })
      expect(within(panel).getByRole('button', { name: '線を消す' })).toBeInTheDocument()
      expect(within(panel).queryByRole('button', { name: 'ケーブルをはさむ' })).not.toBeInTheDocument()
      unmount()
    }
  })
})

describe('SelectionPanel：ケーブルを定義から替える', () => {
  test('送るのは替える要求 1 回だけ（替わりのケーブルを図に載せるのはサーバ）。替えたら取り直す', async () => {
    const r = renderPanel(
      { type: 'line', key: 'k4' },
      {
        'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 })] }),
        'POST /api/items/4/swap': () =>
          json({ connections: [], item: itemOf({ id: 9, definition_id: 3 }), definition: cableDefinition() }),
      },
    )
    const panel = screen.getByRole('region', { name: '選んだもの' })
    await r.user.click(within(panel).getByRole('button', { name: 'ケーブルを替える' }))
    await r.user.click(await within(panel).findByRole('button', { name: 'HDMI ケーブル' }))
    await waitFor(() => expect(r.refresh).toHaveBeenCalled())
    expect(r.sent('POST /api/items/4/swap')).toHaveLength(1)
    expect(r.sent('POST /api/items/4/swap')[0].body).toEqual({ definition_id: 3 })
    expect(r.sent('POST /api/diagrams/1/items')).toHaveLength(0)
    expect(screen.getByRole('status', { name: 'ページの誤り' })).toBeEmptyDOMElement()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('SelectionPanel：直接の線', () => {
  test('「ケーブルをはさむ」と「線を消す」', async () => {
    const r = renderPanel({ type: 'line', key: 'c3' }, { 'DELETE /api/connections/3': ok })
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'ケーブルを替える' })).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '直接つなぐに変える' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'ケーブルをはさむ' })).toBeInTheDocument()
    await r.user.click(within(panel).getByRole('button', { name: '線を消す' }))
    await waitFor(() => expect(r.sent('DELETE /api/connections/3')).toHaveLength(1))
  })

  // 実物（箱）、ケーブルの線、直接の線（この図に無い実物は、下の「箱が無い実物」で確かめる）
  test.each<[string, Selection]>([
    ['実物', { type: 'item', itemId: 1 }],
    ['ケーブルの線', { type: 'line', key: 'k4' }],
    ['直接の線', { type: 'line', key: 'c3' }],
  ])('%sの詳細に、「選ぶのをやめる」のボタンが無い', (_name, selection) => {
    renderPanel(selection)
    expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
  })
})

describe('SelectionPanel：つながり', () => {
  // 予備の PC（3）だけ、図に載っていない。モニター（2）は、HDMI 入力がケーブル 4 で PC へ（線 k4）、USB-C が予備の PC へ（印 s2-22）
  const partial: Graph = { ...graph, diagram_items: [onDiagram(1), onDiagram(2, 300), onDiagram(4, 150), onDiagram(5, 0, 300), onDiagram(6, 300, 300)] }
  const linksOf = () => screen.getByRole('region', { name: 'つながり' })

  test('箱を選ぶと「つながり」が出る。「定義を見る」の下、「この図から外す」の上', () => {
    renderPanel({ type: 'item', itemId: 2 }, {}, partial)
    const section = linksOf()
    const rows = within(section).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('HDMI 入力 → メーカー PC-1 パソコン — HDMI 出力')
    expect(rows[0]).toHaveTextContent('HDMI ケーブル（150 cm）')
    expect(rows[0]).not.toHaveTextContent('（この図に無い）')
    expect(rows[1]).toHaveTextContent('USB-C → 予備の PC — LAN')
    expect(rows[1]).toHaveTextContent('（この図に無い）')
    const def = screen.getByRole('link', { name: '定義を見る' })
    const takeOff = screen.getByRole('button', { name: 'この図から外す' })
    expect(def.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(section.compareDocumentPosition(takeOff) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('行を押すと、その線が選ばれる。相手がこの図に無い行は、相手の印が選ばれる', async () => {
    const r = renderPanel({ type: 'item', itemId: 2 }, {}, partial)
    await r.user.click(within(linksOf()).getByRole('button', { name: 'HDMI 入力のつながりを選ぶ: メーカー PC-1 パソコン' }))
    expect(r.onSelect).toHaveBeenLastCalledWith({ type: 'line', key: 'k4' })
    await r.user.click(within(linksOf()).getByRole('button', { name: 'USB-Cのつながりを選ぶ: 予備の PC' }))
    expect(r.onSelect).toHaveBeenLastCalledWith({ type: 'stub', key: 's2-22' })
  })

  test('種類で絞って、線も印も見えていない行は、ボタンにならない（文は出る）', () => {
    // ネットワークで絞る：ケーブルの線 k4（HDMI）は見えない。予備の PC への印（LAN と USB-C）は見える
    renderPanel({ type: 'item', itemId: 2 }, {}, partial, 'network')
    const section = linksOf()
    expect(within(section).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['USB-Cのつながりを選ぶ: 予備の PC'])
    expect(within(section).getAllByRole('listitem')[0]).toHaveTextContent('HDMI 入力 → メーカー PC-1 パソコン — HDMI 出力')
  })

  test('つながりの無い実物は「つながっていません」と空きの数。片側だけつながったケーブルの箱にも出る', () => {
    const { unmount } = renderPanel({ type: 'item', itemId: 5 })
    expect(within(linksOf()).getByText('つながっていません')).toBeInTheDocument()
    expect(within(linksOf()).getByText('空き 2')).toBeInTheDocument()
    unmount()
    const oneSided: Graph = { ...graph, connections: [connectionOf({ id: 7, a: { item_id: 1, port_id: 12 }, b: { item_id: 5, port_id: 31 } })] }
    renderPanel({ type: 'item', itemId: 5 }, {}, oneSided)
    expect(within(linksOf()).getAllByRole('listitem')[0]).toHaveTextContent('端 1 → メーカー PC-1 パソコン — LAN')
    expect(within(linksOf()).getByText('空き 1')).toBeInTheDocument()
  })

  test('線の詳細には出さない', () => {
    renderPanel({ type: 'line', key: 'k4' })
    expect(screen.queryByRole('region', { name: 'つながり' })).not.toBeInTheDocument()
  })
})

describe('SelectionPanel：箱が無い実物（この図に無い、線として描くケーブル）', () => {
  // 予備の PC（3）は、図 1 に無い。ほかは、いままでどおり
  const offGraph = { ...graph, diagram_items: graph.diagram_items.filter((r) => r.item_id !== 3) }

  function renderOff(
    selection: Selection,
    putOn: (itemId: number) => Promise<Outcome> = vi.fn(async () => ({ ok: true as const })),
    canPutOn: (id: number) => boolean = (id) => id === 3,
  ) {
    stubApi({ 'GET /api/definitions': () => json({ definitions: [] }) })
    const { boxes, lines, stubs } = toDiagram(offGraph, 1)
    const r = renderWithActions(offGraph, (actions) => (
      <SelectionPanel
        graph={offGraph}
        boxes={boxes}
        lines={lines}
        stubs={stubs}
        selection={selection}
        actions={actions}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        putOn={putOn}
        canPutOn={canPutOn}
      />
    ))
    return { ...r, putOn }
  }

  test('名前の欄、定義を見る、つながり（相手に「（この図に無い）」は付けない＝相手は図にある）、この図に載せる、実物を消す。「この図から外す」は無い', () => {
    renderOff({ type: 'item', itemId: 3 })
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading', { name: '機器 予備の PC' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('textbox', { name: '名前' })).toHaveValue('予備の PC')
    expect(within(panel).getByRole('link', { name: '定義を見る' })).toBeInTheDocument()
    const links = within(panel).getByRole('region', { name: 'つながり' })
    expect(within(links).getAllByRole('listitem')[0]).toHaveTextContent('LAN → メーカー MON-27 モニター — USB-C')
    // この実物は図に無いので、行から線は選べない（ボタンにしない）
    expect(within(links).queryByRole('button')).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'この図に載せる' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: '実物を消す' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'この図から外す' })).not.toBeInTheDocument()
  })

  test('「この図に載せる」で putOn（その実物）。失敗の文は、パネルに出す', async () => {
    const putOn = vi.fn(async (): Promise<Outcome> => ({ ok: false, fields: { items: '実物が見つかりません' }, top: null, closed: false }))
    const r = renderOff({ type: 'item', itemId: 3 }, putOn)
    await r.user.click(screen.getByRole('button', { name: 'この図に載せる' }))
    expect(putOn).toHaveBeenCalledWith(3)
    expect(await screen.findByRole('alert')).toHaveTextContent('実物が見つかりません')
  })

  test('線として描くケーブルで、両端の片方がこの図に無い：つながり（ケーブルの 2 つの端子と相手）と、「両端の実物がこの図に載ると、線として出ます」', () => {
    // モニター（2）が図に無い。線 k4 は、この図に描かれない（PC の側に印）
    const g: Graph = { ...graph, diagram_items: graph.diagram_items.filter((r) => r.item_id !== 2) }
    stubApi({ 'GET /api/definitions': () => json({ definitions: [] }) })
    const { boxes, lines, stubs } = toDiagram(g, 1)
    renderWithActions(g, (actions) => (
      <SelectionPanel graph={g} boxes={boxes} lines={lines} stubs={stubs} selection={{ type: 'item', itemId: 4 }} actions={actions} onClose={vi.fn()} onSelect={vi.fn()} />
    ))
    const panel = screen.getByRole('region', { name: '選んだもの' })
    const links = within(panel).getByRole('region', { name: 'つながり' })
    const rows = within(links).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('端 1 → メーカー PC-1 パソコン — HDMI 出力')
    expect(rows[0]).not.toHaveTextContent('（この図に無い）')
    expect(rows[1]).toHaveTextContent('端 2 → メーカー MON-27 モニター — HDMI 入力')
    expect(rows[1]).toHaveTextContent('（この図に無い）')
    expect(within(links).queryByText('つながっていません')).not.toBeInTheDocument()
    // 読むだけ（押して選べる線が、図に無い）
    expect(within(links).queryByRole('button')).not.toBeInTheDocument()
    expect(within(panel).getByText('両端の実物がこの図に載ると、線として出ます')).toBeInTheDocument()
    expect(within(panel).queryByText('いまの絞り込みでは、線が表示されません')).not.toBeInTheDocument()
  })

  test('線として描くケーブルで、種類で絞っていて線が見えない：つながりと、「いまの絞り込みでは、線が表示されません」', () => {
    // ネットワークで絞る：ケーブルの線 k4（HDMI）は見えない（両端の箱は図にある）
    renderPanel({ type: 'item', itemId: 4 }, {}, graph, 'network')
    const panel = screen.getByRole('region', { name: '選んだもの' })
    const rows = within(within(panel).getByRole('region', { name: 'つながり' })).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('端 1 → メーカー PC-1 パソコン — HDMI 出力'),
      expect.stringContaining('端 2 → メーカー MON-27 モニター — HDMI 入力'),
    ])
    expect(within(panel).getByText('いまの絞り込みでは、線が表示されません')).toBeInTheDocument()
    expect(within(panel).queryByText('両端の実物がこの図に載ると、線として出ます')).not.toBeInTheDocument()
  })

  test('載せられない実物（線として描くケーブル）には、「この図に載せる」を出さない', () => {
    renderOff({ type: 'item', itemId: 4 }, undefined, () => false)
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'この図に載せる' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: '実物を消す' })).toBeInTheDocument()
  })
})

describe('SelectionPanel：挿し直す', () => {
  const moved = (id: number, a: { item_id: number; port_id: number }, b: { item_id: number; port_id: number }) => () =>
    json({ connections: [connectionOf({ id, a, b })], item: null, definition: null })

  test('直接の線：両端のそれぞれに「挿し直す」（名前は「（実物 — 端子）の側を挿し直す」）', () => {
    renderPanel({ type: 'line', key: 'c3' })
    const panel = screen.getByRole('region', { name: '選んだもの' })
    const ends = within(panel).getByRole('list', { name: '両端' })
    const items = within(ends).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('予備の PC の LAN')
    expect(within(items[0]).getByRole('button', { name: '（予備の PC — LAN）の側を挿し直す' })).toHaveTextContent(/^挿し直す$/)
    expect(items[1]).toHaveTextContent('メーカー MON-27 モニター の USB-C')
    expect(within(items[1]).getByRole('button', { name: '（メーカー MON-27 モニター — USB-C）の側を挿し直す' })).toHaveAttribute('aria-expanded', 'false')
  })

  test('押すと欄が開き、選んで送ると replug（その端と、挿す先）', async () => {
    const r = renderPanel({ type: 'line', key: 'c3' }, { 'POST /api/connections/3/move': moved(70, { item_id: 3, port_id: 12 }, { item_id: 1, port_id: 12 }) })
    const opener = screen.getByRole('button', { name: '（メーカー MON-27 モニター — USB-C）の側を挿し直す' })
    await r.user.click(opener)
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    const select = screen.getByRole('combobox', { name: '挿し直す先' })
    expect(select).toHaveFocus()
    await r.user.selectOptions(select, 'メーカー PC-1 パソコン — LAN')
    await r.user.click(screen.getByRole('button', { name: '挿し直す' }))
    await waitFor(() => expect(r.sent('POST /api/connections/3/move')).toHaveLength(1))
    expect(r.sent('POST /api/connections/3/move')[0].body).toEqual({ from: { item_id: 2, port_id: 22 }, to: { item_id: 1, port_id: 12 } })
    // 選んでいるものは、やめない（Editor が、取り直した後に、挿し直した線を選び直す）
    expect(r.onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('combobox', { name: '挿し直す先' })).not.toBeInTheDocument())
  })

  test('ケーブルの線にも、両端に「挿し直す」。from の側を送ると 1 つ目の結線。終わったら欄を閉じ、焦点は開いたボタンへ', async () => {
    const r = renderPanel({ type: 'line', key: 'k4' }, { 'POST /api/connections/1/move': moved(71, { item_id: 3, port_id: 11 }, { item_id: 4, port_id: 31 }) })
    const opener = screen.getByRole('button', { name: '（メーカー PC-1 パソコン — HDMI 出力）の側を挿し直す' })
    expect(screen.getByRole('button', { name: '（メーカー MON-27 モニター — HDMI 入力）の側を挿し直す' })).toBeInTheDocument()
    await r.user.click(opener)
    await r.user.selectOptions(screen.getByRole('combobox', { name: '挿し直す先' }), '予備の PC — HDMI 出力')
    await r.user.click(screen.getByRole('button', { name: '挿し直す' }))
    await waitFor(() => expect(r.sent('POST /api/connections/1/move')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('combobox', { name: '挿し直す先' })).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
    expect(r.onClose).not.toHaveBeenCalled()
  })

  test('「やめる」・Esc で欄を閉じ、焦点は開いたボタンへ。もう一方の端の欄は、一度に 1 つだけ', async () => {
    const r = renderPanel({ type: 'line', key: 'c3' })
    const from = screen.getByRole('button', { name: '（予備の PC — LAN）の側を挿し直す' })
    const to = screen.getByRole('button', { name: '（メーカー MON-27 モニター — USB-C）の側を挿し直す' })
    await r.user.click(from)
    await r.user.click(to)
    expect(screen.getAllByRole('combobox', { name: '挿し直す先' })).toHaveLength(1)
    expect(from).toHaveAttribute('aria-expanded', 'false')
    expect(to).toHaveAttribute('aria-expanded', 'true')
    const seen: boolean[] = []
    const listener = (e: KeyboardEvent) => seen.push(e.defaultPrevented)
    document.addEventListener('keydown', listener)
    await r.user.keyboard('{Escape}')
    document.removeEventListener('keydown', listener)
    // 選ぶのをやめる Esc には渡さない
    expect(seen).toEqual([true])
    expect(screen.queryByRole('combobox', { name: '挿し直す先' })).not.toBeInTheDocument()
    expect(to).toHaveFocus()
    await r.user.click(to)
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.queryByRole('combobox', { name: '挿し直す先' })).not.toBeInTheDocument()
    expect(to).toHaveFocus()
  })

  test('相手の印の詳細には、「挿し直す」が無い', () => {
    // 図 2 には予備の PC だけ（LAN の相手のモニターは、図 2 に無い → 印）
    const g: Graph = { ...graph, diagrams: [{ id: 2, name: '棚' }, { id: 1, name: '全体' }], diagram_items: [...graph.diagram_items, onDiagram(3, 0, 0, 2)] }
    stubApi({ 'GET /api/definitions': () => json({ definitions: [] }) })
    const { boxes, lines, stubs } = toDiagram(g, 2)
    expect(stubs).toHaveLength(1)
    renderWithActions(g, (actions) => (
      <DiagramSelectionTab
        graph={g}
        boxes={boxes}
        lines={lines}
        stubs={stubs}
        diagrams={g.diagrams}
        position={() => ({ x: 0, y: 0 })}
        selection={{ type: 'stub', key: stubs[0].key }}
        actions={actions}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        headingRef={createRef()}
        paneRef={createRef()}
        emptyRef={createRef()}
        paneFocusedRef={{ current: false }}
        putOn={vi.fn()}
        canPutOn={() => false}
      />
    ))
    // 印の詳細そのものは出ている（見出しは相手の名前、つながりの文、「この図に載せる」）
    expect(screen.getByRole('heading', { level: 2, name: 'この図に無い相手: メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(screen.getByText('予備の PC の LAN は、メーカー MON-27 モニター につながっています')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'この図に載せる' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /挿し直す/ })).not.toBeInTheDocument()
  })
})

describe('SelectionPanel：線の位置を戻す', () => {
  const shifted = (connectionId: number): Graph => ({ ...graph, diagram_lines: [{ diagram_id: 1, connection_id: connectionId, dx: 24 }] })

  test.each<[string, string, number]>([
    ['直接の線', 'c3', 3],
    ['ケーブルの線', 'k4', 1],
  ])('%s：ずれが 0 でないときだけ「線の位置を戻す」。押すと、ずれを 0 にして送る', async (_name, key, connectionId) => {
    const r = renderPanel({ type: 'line', key }, { 'PUT /api/diagrams/1/lines': ok }, shifted(connectionId))
    await r.user.click(screen.getByRole('button', { name: '線の位置を戻す' }))
    await waitFor(() => expect(r.sent('PUT /api/diagrams/1/lines')).toHaveLength(1))
    expect(r.sent('PUT /api/diagrams/1/lines')[0].body).toEqual({ lines: [{ connection_id: connectionId, dx: 0 }] })
  })

  test('押すと、焦点を見出しへ移してから送る（ボタンは、控えが替わるとすぐ消える）', async () => {
    const g = shifted(3)
    const calls = stubApi({ 'GET /api/definitions': () => json({ definitions: [] }), 'PUT /api/diagrams/1/lines': ok })
    const { boxes, lines, stubs } = toDiagram(g, 1)
    const headingRef = createRef<HTMLHeadingElement>()
    const r = renderWithActions(g, (actions) => (
      <SelectionPanel graph={g} boxes={boxes} lines={lines} stubs={stubs} selection={{ type: 'line', key: 'c3' }} actions={actions} onClose={vi.fn()} onSelect={vi.fn()} headingRef={headingRef} />
    ))
    await r.user.click(screen.getByRole('button', { name: '線の位置を戻す' }))
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus()
    await waitFor(() => expect(calls.filter((c) => c.key === 'PUT /api/diagrams/1/lines')).toHaveLength(1))
  })

  test('ずれが 0 なら出さない', () => {
    renderPanel({ type: 'line', key: 'c3' })
    expect(screen.queryByRole('button', { name: '線の位置を戻す' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '線を消す' })).toBeInTheDocument()
  })
})
