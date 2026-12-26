import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { json, stubApi } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import type { Graph } from '../types'
import ConnectionList from './ConnectionList'
import { toDiagram } from './model'

const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3, name: '予備の PC' }), itemOf({ id: 4, definition_id: 3, cable_length_cm: 200 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' }),
  ],
})

function renderList(g: Graph, handlers: Record<string, (body: unknown) => Response> = {}) {
  const calls = stubApi(handlers)
  const onSelect = vi.fn()
  const { boxes, lines, stubs } = toDiagram(g, 1)
  const r = renderWithActions(g, (actions) => (
    <ConnectionList graph={g} boxes={boxes} lines={lines} stubs={stubs} actions={actions} onSelect={onSelect} />
  ))
  return { ...r, calls, onSelect }
}

describe('ConnectionList', () => {
  test('ケーブルをはさんだ結線は 1 行。相手、ケーブル（長さつき）、警告', () => {
    renderList(graph)
    const rows = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('メーカー PC-1 パソコン — HDMI 出力')
    expect(rows[0]).toHaveTextContent('相手: メーカー MON-27 モニター — HDMI 入力')
    expect(rows[0]).toHaveTextContent('ケーブル: HDMI ケーブル（2 m）')
    expect(rows[1]).toHaveTextContent('予備の PC — LAN')
    expect(rows[1]).toHaveTextContent('端子の形が合いません')
    expect(rows[1]).not.toHaveTextContent('ケーブル:')
  })

  test('名前の無いポートは、作った名前で出す。USB のホストどうしの線は「ホストどうしをつないでいます」', () => {
    const usbOut = graphDefinitionOf({
      id: 7,
      ports: [
        { id: 71, port_key: '7100000000000000', label: '', shape: 'usb-a', gender: 'female', standard: '', direction: 'out' },
        { id: 72, port_key: '7200000000000000', label: '', shape: 'usb-a', gender: 'male', standard: '', direction: 'out' },
      ],
    })
    const g = graphOf({
      definitions: [usbOut],
      items: [itemOf({ id: 8, definition_id: 7, name: 'A' }), itemOf({ id: 9, definition_id: 7, name: 'B' })],
      connections: [connectionOf({ id: 1, a: { item_id: 8, port_id: 71 }, b: { item_id: 9, port_id: 72 } })],
    })
    renderList(g)
    const rows = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('A — USB-A ホスト 1')
    expect(rows[0]).toHaveTextContent('相手: B — USB-A ホスト 2')
    expect(rows[0]).toHaveTextContent('ホストどうしをつないでいます')
  })

  test('実物の一覧（種類の印つき。ケーブルは長さつき）', () => {
    renderList(graph)
    const rows = within(screen.getByRole('region', { name: '実物' })).getAllByRole('listitem')
    // 種類は、印（KindIcon。読み上げの名前「機器」など）で出す。文には書かない
    expect(rows.map((li) => [within(li).getByRole('img').getAttribute('aria-label'), li.querySelector('.list-text')?.textContent?.trim()])).toEqual([
      ['機器', 'メーカー PC-1 パソコン'],
      ['機器', 'メーカー MON-27 モニター'],
      ['機器', '予備の PC'],
      ['ケーブル', 'HDMI ケーブル（2 m）'],
    ])
  })

  test('一覧のボタンは、行ごとに名前が違う（相手を名前に入れる）。「選ぶ」はアイコンだけ（title は「選ぶ」）', () => {
    renderList(graph)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual([
      'メーカー PC-1 パソコン — HDMI 出力 と メーカー MON-27 モニター — HDMI 入力 の結線を選ぶ',
      'メーカー PC-1 パソコン — HDMI 出力 と メーカー MON-27 モニター — HDMI 入力 の結線を外す',
      '予備の PC — LAN と メーカー MON-27 モニター — USB-C の結線を選ぶ',
      '予備の PC — LAN と メーカー MON-27 モニター — USB-C の結線を外す',
      'メーカー PC-1 パソコンを選ぶ',
      'メーカー MON-27 モニターを選ぶ',
      '予備の PCを選ぶ',
      'HDMI ケーブル（2 m）を選ぶ',
    ])
    const select = screen.getByRole('button', { name: 'メーカー PC-1 パソコンを選ぶ' })
    expect(select).toHaveAttribute('title', '選ぶ')
    expect(select).not.toHaveTextContent('選ぶ')
    // 「外す」は結線の操作なので、文字のまま
    expect(screen.getByRole('button', { name: /^予備の PC — LAN と .* の結線を外す$/ })).toHaveTextContent('外す')
  })

  test('「外す」で、ケーブルをはさんだ 2 つの結線を消す', async () => {
    const r = renderList(graph, { 'DELETE /api/connections/1': () => json({ ok: true }), 'DELETE /api/connections/2': () => json({ ok: true }) })
    const row = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')[0]
    await r.user.click(within(row).getByRole('button', { name: /の結線を外す$/ }))
    await waitFor(() => expect(r.calls.map((c) => c.key)).toEqual(['DELETE /api/connections/1', 'DELETE /api/connections/2']))
    await waitFor(() => expect(r.refresh).toHaveBeenCalledTimes(1))
  })

  test('「選ぶ」で、その線や実物を選ぶ', async () => {
    const r = renderList(graph)
    const line = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')[0]
    await r.user.click(within(line).getByRole('button', { name: /の結線を選ぶ$/ }))
    expect(r.onSelect).toHaveBeenLastCalledWith({ type: 'line', key: 'k4' })
    const item = within(screen.getByRole('region', { name: '実物' })).getAllByRole('listitem')[2]
    await r.user.click(within(item).getByRole('button', { name: '予備の PCを選ぶ' }))
    expect(r.onSelect).toHaveBeenLastCalledWith({ type: 'item', itemId: 3 })
  })

  test('結線が 0 本', () => {
    renderList(graphOf())
    expect(screen.getByText('結線はありません')).toBeInTheDocument()
  })
})
