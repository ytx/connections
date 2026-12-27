import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { json, stubApi } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { expectUniqueNames } from '../../test/names'
import type { Graph } from '../types'
import ConnectionList from './ConnectionList'
import { toDiagram, type Selection } from './model'

const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3, name: '予備の PC' }), itemOf({ id: 4, definition_id: 3, cable_length_cm: 200 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' }),
  ],
})

function renderList(g: Graph, handlers: Record<string, (body: unknown) => Response> = {}, selected: Selection | null = null) {
  const calls = stubApi(handlers)
  const onSelect = vi.fn()
  const { boxes, lines, stubs } = toDiagram(g, 1)
  const r = renderWithActions(g, (actions) => (
    <ConnectionList graph={g} boxes={boxes} lines={lines} stubs={stubs} actions={actions} onSelect={onSelect} selected={selected} />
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

  test('見出しの順は、実物 → 結線', () => {
    renderList(graph)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['実物と結線', '実物', '結線'])
  })

  test('行の名前がボタン（「選ぶ」の矢印は無い）。「外す」はアイコンだけ。同じ名前のボタンが 2 つ無い', () => {
    renderList(graph)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())
    expect(names).toEqual([
      'メーカー PC-1 パソコン',
      'メーカー MON-27 モニター',
      '予備の PC',
      'HDMI ケーブル（2 m）',
      'メーカー PC-1 パソコン — HDMI 出力、相手: メーカー MON-27 モニター — HDMI 入力 の結線',
      'メーカー PC-1 パソコン — HDMI 出力、相手: メーカー MON-27 モニター — HDMI 入力 の結線を外す',
      '予備の PC — LAN、相手: メーカー MON-27 モニター — USB-C の結線',
      '予備の PC — LAN、相手: メーカー MON-27 モニター — USB-C の結線を外す',
    ])
    expectUniqueNames(screen.getByRole('region', { name: '実物' }).parentElement as HTMLElement)
    expect(screen.queryByRole('button', { name: /を選ぶ$/ })).not.toBeInTheDocument()
    // 実物の名前のボタン：読み上げの名前は、種類の印と名前。title に全文（「…」で切れたときのため）
    const pc = screen.getByRole('button', { name: '機器 メーカー PC-1 パソコン' })
    expect(pc).toHaveAttribute('title', 'メーカー PC-1 パソコン')
    // 結線の名前のボタン：ケーブルと警告は、説明で読む。title に全文
    const warned = screen.getByRole('button', { name: '予備の PC — LAN、相手: メーカー MON-27 モニター — USB-C の結線' })
    expect(warned).toHaveAccessibleDescription(/端子の形が合いません/)
    expect(warned.getAttribute('title')).toContain('相手: メーカー MON-27 モニター — USB-C')
    // 「外す」はアイコンだけ（見える文字は無い。title は「外す」）
    const unlink = screen.getByRole('button', { name: /^予備の PC — LAN、相手: .* の結線を外す$/ })
    expect(unlink).toHaveClass('icon-button')
    expect(unlink).toHaveTextContent(/^$/)
    expect(unlink).toHaveAttribute('title', '外す')
  })

  test('選んでいる行の名前に aria-current="true"。ほかの行には付かない', () => {
    renderList(graph, {}, { type: 'item', itemId: 3 })
    const current = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-current') === 'true')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAccessibleName('機器 予備の PC')
    expect(current[0].closest('li')).toHaveClass('is-current')
  })

  test('選んでいる線の行に aria-current="true"', () => {
    renderList(graph, {}, { type: 'line', key: 'k4' })
    const row = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')[0]
    expect(within(row).getByRole('button', { name: /の結線$/ })).toHaveAttribute('aria-current', 'true')
  })

  test('「外す」で、ケーブルをはさんだ 2 つの結線を消す', async () => {
    const r = renderList(graph, { 'DELETE /api/connections/1': () => json({ ok: true }), 'DELETE /api/connections/2': () => json({ ok: true }) })
    const row = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')[0]
    await r.user.click(within(row).getByRole('button', { name: /の結線を外す$/ }))
    await waitFor(() => expect(r.calls.map((c) => c.key)).toEqual(['DELETE /api/connections/1', 'DELETE /api/connections/2']))
    await waitFor(() => expect(r.refresh).toHaveBeenCalledTimes(1))
  })

  test('名前を押すと、その線や実物を選ぶ', async () => {
    const r = renderList(graph)
    const line = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')[0]
    await r.user.click(within(line).getByRole('button', { name: /の結線$/ }))
    expect(r.onSelect).toHaveBeenLastCalledWith({ type: 'line', key: 'k4' })
    const item = within(screen.getByRole('region', { name: '実物' })).getAllByRole('listitem')[2]
    await r.user.click(within(item).getByRole('button', { name: '機器 予備の PC' }))
    expect(r.onSelect).toHaveBeenLastCalledWith({ type: 'item', itemId: 3 })
  })

  test('結線が 0 本', () => {
    renderList(graphOf())
    expect(screen.getByText('結線はありません')).toBeInTheDocument()
  })
})
