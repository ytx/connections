import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { toDiagram } from './model'
import ReplugForm from './ReplugForm'

// 1 PC、2 モニター、3 予備の PC、4 ケーブル（1 と 2 のあいだ。線 k4）、5 空いているケーブル（箱）。
// 結線 1、2 はケーブル 4 をはさむ。結線 3 は直接（予備の PC の LAN − モニターの USB-C。線 c3）。
// 空いている端子：PC の LAN、予備の PC の HDMI 出力、ケーブル 5 の端 1・端 2（モニターには無い）
const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3, name: '予備の PC' }), itemOf({ id: 4, definition_id: 3 }), itemOf({ id: 5, definition_id: 3 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 } }),
  ],
})
const { boxes, lines } = toDiagram(graph, 1)
const lineOf = (key: string) => lines.find((l) => l.key === key)!

function renderForm(key: string, end: 'from' | 'to', b = boxes, busy = false) {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  const user = userEvent.setup()
  render(<ReplugForm line={lineOf(key)} end={end} boxes={b} busy={busy} onSubmit={onSubmit} onCancel={onCancel} />)
  const options = () => within(screen.getByRole('combobox', { name: '挿し直す先' })).getAllByRole('option').map((o) => o.textContent)
  return { onSubmit, onCancel, user, options }
}

describe('ReplugForm', () => {
  test('ケーブルの線：この図の、空いている端子を「実物の名前 — 端子」で、箱の並びの順に。最初は「選んでください」', () => {
    const r = renderForm('k4', 'to')
    expect(r.options()).toEqual(['選んでください', 'メーカー PC-1 パソコン — LAN', '予備の PC — HDMI 出力', 'HDMI ケーブル — 端 1', 'HDMI ケーブル — 端 2'])
    expect(screen.getByRole('combobox', { name: '挿し直す先' })).toHaveValue('')
  })

  test('直接の線：残る側と同じ実物の端子は、入れない（動かす側と同じ実物は、入れる）', () => {
    // to（モニターの USB-C）を動かす：残るのは予備の PC
    expect(renderForm('c3', 'to').options()).toEqual(['選んでください', 'メーカー PC-1 パソコン — LAN', 'HDMI ケーブル — 端 1', 'HDMI ケーブル — 端 2'])
  })

  test('直接の線の from（予備の PC の LAN）を動かす：残るのはモニター。予備の PC の別の端子は、入れる', () => {
    expect(renderForm('c3', 'from').options()).toContain('予備の PC — HDMI 出力')
  })

  test('選んで「挿し直す」→ onSubmit（挿す先）。選ぶ前は送らない', async () => {
    const r = renderForm('c3', 'to')
    await r.user.click(screen.getByRole('button', { name: '挿し直す' }))
    expect(r.onSubmit).not.toHaveBeenCalled()
    await r.user.selectOptions(screen.getByRole('combobox', { name: '挿し直す先' }), 'メーカー PC-1 パソコン — LAN')
    await r.user.click(screen.getByRole('button', { name: '挿し直す' }))
    expect(r.onSubmit).toHaveBeenCalledWith({ item_id: 1, port_id: 12 })
  })

  test('送っている最中は、押しても送らない（aria-disabled）', async () => {
    const r = renderForm('c3', 'to', boxes, true)
    await r.user.selectOptions(screen.getByRole('combobox', { name: '挿し直す先' }), 'メーカー PC-1 パソコン — LAN')
    const button = screen.getByRole('button', { name: '挿し直す' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(button)
    expect(r.onSubmit).not.toHaveBeenCalled()
  })

  test('「やめる」で onCancel。欄の中のキー（Esc など）は onKeyDown へ（閉じるのは、開いた側の useEscapeClose。SelectionPanel のテスト）', async () => {
    const onKeyDown = vi.fn()
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(<ReplugForm line={lineOf('c3')} end="to" boxes={boxes} busy={false} onSubmit={vi.fn()} onCancel={onCancel} onKeyDown={onKeyDown} />)
    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    screen.getByRole('combobox', { name: '挿し直す先' }).focus()
    await user.keyboard('{Escape}')
    expect(onKeyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }))
  })

  test('空いている端子が無ければ「空いている端子がありません」（選ぶ欄と「挿し直す」は無い。「やめる」はある）', () => {
    const full = boxes.map((b) => ({ ...b, ports: b.ports.map((p) => ({ ...p, connectionId: p.connectionId ?? 99 })) }))
    renderForm('c3', 'to', full)
    expect(screen.getByText('空いている端子がありません')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '挿し直す' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'やめる' })).toBeInTheDocument()
  })
})
