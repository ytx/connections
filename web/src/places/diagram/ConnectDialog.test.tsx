import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi, summaryOf } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram } from '../../test/places'
import type { End, Graph } from '../types'
import ConnectDialog from './ConnectDialog'
import { toDiagram } from './model'

// 実物 1 は PC（0,0）、2 はモニター（300,0）、4 は空いている HDMI ケーブル（実物の長さ 200 cm。(0,300)）
const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 4, definition_id: 3, cable_length_cm: 200 })],
  diagram_items: [onDiagram(1), onDiagram(2, 300, 0), onDiagram(4, 0, 300)],
})
const cableDefs = [summaryOf({ id: 7, kind: 'cable', maker: '', model: '', name: 'DP ケーブル', port_count: 2 })]
const pc: End = { item_id: 1, port_id: 11 }
const monitor: End = { item_id: 2, port_id: 21 }
const direct = { connections: [connectionOf({ id: 5 })], item: null, definition: null }

function renderDialog(
  handlers: Record<string, (body: unknown) => Response | Promise<Response>>,
  ends: { a: End; b: End } = { a: pc, b: monitor },
  g: Graph = graph,
) {
  const calls = stubApi({ 'GET /api/definitions': () => json({ definitions: cableDefs }), ...handlers })
  const onDone = vi.fn()
  const onCancel = vi.fn()
  const r = renderWithActions(g, (actions) => (
    <ConnectDialog graph={g} boxes={toDiagram(g, 1).boxes} ends={ends} actions={actions} onDone={onDone} onCancel={onCancel} />
  ))
  return { ...r, calls, onDone, onCancel }
}

describe('ConnectDialog', () => {
  test('両端を示し、「直接つなぐ」にフォーカス。直接つなぐ → via は null', async () => {
    const r = renderDialog({ 'POST /api/places/1/connections': () => json(direct, 201) })
    const dialog = screen.getByRole('region', { name: 'つなぎ方を選ぶ' })
    expect(dialog).toHaveAccessibleDescription('メーカー PC-1 パソコン の HDMI 出力 と メーカー MON-27 モニター の HDMI 入力')
    expect(within(dialog).getByRole('button', { name: '直接つなぐ' })).toHaveFocus()
    await r.user.click(within(dialog).getByRole('button', { name: '直接つなぐ' }))
    await waitFor(() => expect(r.onDone).toHaveBeenCalledTimes(1))
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/connections')?.body).toEqual({ diagram_id: 1, a: pc, b: monitor, via: null })
  })

  test('両端が同じ実物 → 「直接つなぐ」は出さない', async () => {
    renderDialog({}, { a: pc, b: { item_id: 1, port_id: 12 } })
    expect(await screen.findByRole('button', { name: 'DP ケーブル' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '直接つなぐ' })).not.toBeInTheDocument()
  })

  test('この場所のケーブルを選ぶ → via.item_id。ケーブルは長さつきで見分けられる', async () => {
    const r = renderDialog({ 'POST /api/places/1/connections': () => json(direct, 201) })
    await r.user.click(screen.getByRole('button', { name: 'HDMI ケーブル（2 m）' }))
    await waitFor(() => expect(r.onDone).toHaveBeenCalled())
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/connections')?.body).toEqual({ diagram_id: 1, a: pc, b: monitor, via: { item_id: 4 } })
  })

  test('定義を選ぶ → via.definition_id と、両端の箱の中ほどの位置', async () => {
    const r = renderDialog({ 'POST /api/places/1/connections': () => json(direct, 201) })
    await r.user.click(await screen.findByRole('button', { name: 'DP ケーブル' }))
    await waitFor(() => expect(r.onDone).toHaveBeenCalled())
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/connections')?.body).toEqual({
      diagram_id: 1,
      a: pc,
      b: monitor,
      via: { definition_id: 7, x: 150, y: 0 },
    })
  })

  test('はさめるケーブルが 0 件 → 文と、定義の登録へのリンク', async () => {
    const g = graphOf()
    stubApi({ 'GET /api/definitions': () => json({ definitions: [summaryOf({ kind: 'device' })] }) })
    renderWithActions(g, (actions) => (
      <ConnectDialog graph={g} boxes={toDiagram(g, 1).boxes} ends={{ a: pc, b: monitor }} actions={actions} onDone={vi.fn()} onCancel={vi.fn()} />
    ))
    expect(await screen.findByText('2 つのポートを持つケーブルの定義がありません')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '定義を登録する' })).toHaveAttribute('href', '/definitions/new')
  })

  test('2 回押しても、送るのは 1 回', async () => {
    let resolve: (r: Response) => void = () => {}
    const r = renderDialog({ 'POST /api/places/1/connections': () => new Promise<Response>((res) => (resolve = res)) })
    const button = screen.getByRole('button', { name: '直接つなぐ' })
    await r.user.click(button)
    await r.user.click(button)
    resolve(json(direct, 201))
    await waitFor(() => expect(r.onDone).toHaveBeenCalledTimes(1))
    expect(r.calls.filter((c) => c.key === 'POST /api/places/1/connections')).toHaveLength(1)
  })

  test('422 の via の文は、つなぎ方を選ぶ欄の中', async () => {
    const r = renderDialog({
      'POST /api/places/1/connections': () => failure(422, 'VALIDATION', { via: 'つながっていないケーブルを選んでください' }),
    })
    await r.user.click(screen.getByRole('button', { name: 'HDMI ケーブル（2 m）' }))
    expect(await within(screen.getByRole('region', { name: 'つなぎ方を選ぶ' })).findByRole('alert')).toHaveTextContent('つながっていないケーブルを選んでください')
    expect(r.onDone).not.toHaveBeenCalled()
  })

  test('「やめる」と Esc で onCancel', async () => {
    const r = renderDialog({})
    await r.user.keyboard('{Escape}')
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(r.onCancel).toHaveBeenCalledTimes(2)
  })
})
