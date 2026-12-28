import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../test/places'
import { renderWithProviders } from '../test/render'
import { placeKeys } from './api'
import DiagramPage from './DiagramPage'
import type { DiagramProps } from './diagram/Diagram'
import type { Graph } from './types'

// 図はにせもの。線の key と、選んでいるものを出す
vi.mock('./diagram/Diagram', () => ({
  default: ({ lines, selection, viewRef }: DiagramProps) => {
    viewRef.current = { center: () => ({ x: 0, y: 0 }), rects: () => [] }
    return (
      <div>
        <p>{`線 ${lines.map((l) => l.key).join(',')}`}</p>
        <p>{`選択 ${selection ? JSON.stringify(selection) : 'なし'}`}</p>
      </div>
    )
  },
}))

const renderAt = (route = '/places/1') =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id" element={<DiagramPage />} />
      <Route path="/places/:id/diagrams/:diagramId" element={<DiagramPage />} />
    </Routes>,
    { route, me: signedIn },
  )

// 1 PC、2 モニター、4 と 6 は HDMI ケーブル（6 は「短いの」）
const items = [
  itemOf(),
  itemOf({ id: 2, definition_id: 2 }),
  itemOf({ id: 4, definition_id: 3 }),
  itemOf({ id: 6, definition_id: 3, name: '短いの', cable_length_cm: 50 }),
]
const via = (cable: number, ids: [number, number] = [1, 2]) => [
  connectionOf({ id: ids[0], a: { item_id: 1, port_id: 11 }, b: { item_id: cable, port_id: 31 } }),
  connectionOf({ id: ids[1], a: { item_id: cable, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
]
const graphWith = (connections: Graph['connections']) =>
  graphOf({ definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()], items, connections })

// 左のパネルの「一覧」のタブを開き、線として描くケーブル 4 の行の名前を押す（その線が選ばれ、詳細に出る）
async function selectFirstLine(user: ReturnType<typeof renderAt>['user']) {
  await screen.findByRole('heading', { name: '一覧', level: 2 })
  const list = await screen.findByRole('region', { name: '実物' })
  await user.click(within(list).getByRole('button', { name: 'ケーブル HDMI ケーブル（150 cm）' }))
  return screen.getByRole('region', { name: '選んだもの' })
}

describe('結線図の選択と、途中までの失敗', () => {
  test('パネルから外す：1 つ目は消え、2 つ目が失敗 → ページに文が残り、取り直す', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? graphWith(via(4)) : graphWith([via(4)[1]])),
      'DELETE /api/connections/1': () => json({ ok: true }),
      'DELETE /api/connections/2': () => failure(500, 'SERVER_ERROR'),
    })
    const r = renderAt()
    const panel = await selectFirstLine(r.user)
    await r.user.click(within(panel).getByRole('button', { name: '外す（ケーブルは残す）' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('片方は外しましたが、もう片方を外せませんでした。もう一度、外してください')
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
    // 線が箱になり、パネルは消えても、文は残る
    await waitFor(() => expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('片方は外しましたが')
  })

  test('ケーブルを替えた後は、選択を消す。後で同じ key の線が戻っても、パネルは開かない', async () => {
    let graph = graphWith(via(4))
    stubApi({
      'GET /api/places/1/graph': () => json(graph),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/items/4/swap': () => {
        graph = graphWith(via(6))
        return json({ connections: via(6), item: null, definition: null })
      },
    })
    const r = renderAt()
    const panel = await selectFirstLine(r.user)
    await r.user.click(within(panel).getByRole('button', { name: 'ケーブルを替える' }))
    await r.user.click(await within(panel).findByRole('button', { name: '短いの（50 cm）' }))
    await waitFor(() => expect(screen.getByText('線 k6')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(screen.getByText('図の中の箱か線を選んでください').closest('p')).toHaveFocus()
    // ケーブル 4 を、また別の結線にはさむ（ほかの画面で）→ k4 が戻る
    graph = graphWith(via(4, [7, 8]))
    await r.client.invalidateQueries({ queryKey: placeKeys.graph(1) })
    await waitFor(() => expect(screen.getByText('線 k4')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('選んでいた線が、取り直しで無くなる → 選択を消し、フォーカスを詳細の案内の文（読み上げだけ）へ', async () => {
    let graph = graphWith(via(4))
    stubApi({ 'GET /api/places/1/graph': () => json(graph) })
    const r = renderAt()
    const panel = await selectFirstLine(r.user)
    // 広い画面では、焦点は一覧の行に残る。利用者が詳細の中へ移ってから、線が無くなる形にする
    const heading = within(panel).getByRole('heading', { name: /^ケーブル HDMI ケーブル/ })
    act(() => heading.focus())
    expect(heading).toHaveFocus()
    graph = graphWith([])
    await r.client.invalidateQueries({ queryKey: placeKeys.graph(1) })
    await waitFor(() => expect(screen.getByText('選択 なし')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(screen.getByText('図の中の箱か線を選んでください').closest('p')).toHaveFocus()
    // 同じ線が戻っても、開かない
    graph = graphWith(via(4))
    await r.client.invalidateQueries({ queryKey: placeKeys.graph(1) })
    await waitFor(() => expect(screen.getByText('線 k4')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
  })

  test('線を選んだまま絞り方を変え、その線が消える → 詳細は、何も選んでいないとき（空）に戻る', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphWith(via(4))) })
    const r = renderAt()
    const panel = await selectFirstLine(r.user)
    expect(within(panel).getByRole('heading', { name: /^ケーブル HDMI ケーブル/ })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: /^種類で絞る/ }))
    await r.user.click(within(screen.getByRole('list', { name: '種類で絞る' })).getByRole('link', { name: '電源' }))
    await waitFor(() => expect(screen.getByText('選択 なし')).toBeInTheDocument())
    expect(screen.queryByText('線 k4')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '詳細' })).toHaveTextContent(/^詳細図の中の箱か線を選んでください$/) // 見出し「詳細」と、読み上げだけの案内
    expect(screen.getByText('図の中の箱か線を選んでください')).toHaveClass('visually-hidden')
  })

  test('薄く描く箱も選べる（詳細に、その箱の内容が出る）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphWith(via(4))) })
    // 電源に絞ると、線は無く、PC もモニターも薄い
    const r = renderAt('/places/1/diagrams/1?only=power')
    await screen.findByRole('heading', { name: '一覧', level: 2 })
    const rows = within(await screen.findByRole('region', { name: '実物' })).getAllByRole('listitem')
    const monitorRow = rows.find((li) => li.textContent?.includes('モニター'))
    if (!monitorRow) throw new Error('モニターの行がありません')
    await r.user.click(within(monitorRow).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    const panel = screen.getByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
  })
})
