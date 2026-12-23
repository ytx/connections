import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../test/places'
import { renderWithProviders } from '../test/render'
import DiagramPage from './DiagramPage'
import type { DiagramProps } from './diagram/Diagram'

// jsdom では React Flow の大きさを測れないので、図はにせものに替える。
// にせものは、箱の題名と位置を出し、「実物 1 を動かす」で onMove を呼ぶ（小数の位置。丸めはページの仕事）
vi.mock('./diagram/Diagram', () => ({
  default: ({ boxes, lines, onMove }: DiagramProps) => (
    <div>
      <ul aria-label="にせものの図">
        {boxes.map((b) => (
          <li key={b.itemId}>{`${b.title} ${b.x},${b.y}`}</li>
        ))}
      </ul>
      <p>{`線 ${lines.length}`}</p>
      <button type="button" onClick={() => onMove([{ itemId: 1, x: 10.6, y: -3.2 }])}>
        実物 1 を動かす
      </button>
    </div>
  ),
}))

const renderAt = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id" element={<DiagramPage />} />
    </Routes>,
    { route, me: signedIn },
  )

const boxTexts = () => within(screen.getByRole('list', { name: 'にせものの図' })).getAllByRole('listitem').map((li) => li.textContent)

describe('DiagramPage', () => {
  test('読み込み中の後に、場所の名前と図', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf()) })
    renderAt('/places/1')
    expect(screen.getByText('読み込み中…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '自宅' })).toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
    expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0', 'メーカー MON-27 モニター 300,0'])
    expect(screen.getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
  })

  test('無い場所（404）は「場所が見つかりません」と、一覧へのリンク', async () => {
    stubApi({ 'GET /api/places/9/graph': () => failure(404, 'NOT_FOUND') })
    renderAt('/places/9')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
  })

  test('数でない id は、問い合わせずに「場所が見つかりません」', async () => {
    const calls = stubApi({})
    renderAt('/places/abc')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  test('通信の失敗は、やり直せる', async () => {
    let n = 0
    stubApi({
      'GET /api/places/1/graph': () => (++n === 1 ? failure(500, 'SERVER_ERROR') : json(graphOf())),
    })
    const r = renderAt('/places/1')
    const alert = await screen.findByRole('alert')
    await r.user.click(within(alert).getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByRole('heading', { name: '自宅' })).toBeInTheDocument()
  })

  test('実物が 0 個なら「実物を置いてください」（図は出さない）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ items: [], definitions: [] })) })
    renderAt('/places/1')
    expect(await screen.findByText('実物を置いてください')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'にせものの図' })).not.toBeInTheDocument()
  })

  test('箱を動かす → 整数に丸めた位置を保存し、図はその位置', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'PUT /api/places/1/layout': () => json({ ok: true }),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('PUT /api/places/1/layout'))
    expect(calls.find((c) => c.key === 'PUT /api/places/1/layout')?.body).toEqual({ items: [{ id: 1, x: 11, y: -3 }] })
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 11,-3'))
    expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('保存の失敗 → 「位置を保存できませんでした」。graph を取り直し、図はサーバの位置に戻る', async () => {
    let resolvePut: (r: Response) => void = () => {}
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'PUT /api/places/1/layout': () => new Promise<Response>((res) => (resolvePut = res)),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    // 送っている間は、動かした位置のまま
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 11,-3'))
    resolvePut(failure(500, 'SERVER_ERROR'))
    expect(await screen.findByRole('alert')).toHaveTextContent('位置を保存できませんでした')
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 0,0'))
    // 保存は送り直さない
    expect(calls.filter((c) => c.key === 'PUT /api/places/1/layout')).toHaveLength(1)
  })

  test('「一覧で見る」に、実物と結線（両端、ケーブル、警告の文）', async () => {
    const graph = graphOf({
      definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
      items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3, name: '予備の PC' }), itemOf({ id: 4, definition_id: 3 })],
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
        connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
        connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' }),
      ],
    })
    stubApi({ 'GET /api/places/1/graph': () => json(graph) })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByText('一覧で見る'))
    const items = within(screen.getByRole('region', { name: '実物' })).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      'メーカー PC-1 パソコン（機器）',
      'メーカー MON-27 モニター（機器）',
      '予備の PC（機器）',
      'HDMI ケーブル（ケーブル）',
    ])
    const lines = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')
    expect(lines.map((li) => li.textContent)).toEqual([
      'メーカー PC-1 パソコン の HDMI 出力 — メーカー MON-27 モニター の HDMI 入力（ケーブル: HDMI ケーブル（150 cm））',
      '予備の PC の LAN — メーカー MON-27 モニター の USB-C。注意: 端子の形が合いません',
    ])
  })

  test('サーバの内容が壊れている（定義の無い実物）→ 誤りの文', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ definitions: [graphDefinitionOf()] })) })
    renderAt('/places/1')
    expect(await screen.findByRole('alert')).toHaveTextContent('場所の内容を読めませんでした')
  })
})
