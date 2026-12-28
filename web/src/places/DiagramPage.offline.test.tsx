import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { noteResponse } from '../api/offline'
import { json, signedIn, stubApi } from '../test/definitions'
import { graphOf, onDiagram } from '../test/places'
import { renderWithProviders } from '../test/render'
import DiagramPage from './DiagramPage'
import type { DiagramProps } from './diagram/Diagram'

// 図はにせもの（jsdom では React Flow の大きさを測れない）。「実物 1 を動かす」は、読み取り専用かに関わらず onMove を呼ぶ
// （本物の図は、読み取り専用では呼ばない。ページの側でも送らないことを確かめる）
vi.mock('./diagram/Diagram', () => ({
  default: ({ boxes, onMove, viewRef }: DiagramProps) => {
    viewRef.current = { center: () => ({ x: 0, y: 0 }), rects: () => [] }
    return (
      <div>
        <ul aria-label="にせものの図">
          {boxes.map((b) => (
            <li key={b.itemId}>{`${b.title} ${b.x},${b.y}`}</li>
          ))}
        </ul>
        <button type="button" onClick={() => onMove([{ itemId: 1, x: 10, y: 20 }])}>
          実物 1 を動かす
        </button>
      </div>
    )
  },
}))

const AT = '2026-12-27T01:02:03.000Z'
// Service Worker が控えから返した応答（取得した時刻のヘッダ付き）
const cachedJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'X-Connections-Cached-At': AT } })
const offline = () => {
  throw new TypeError('Failed to fetch')
}

const renderAt = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id" element={<DiagramPage />} />
      <Route path="/places/:id/diagrams/:diagramId" element={<DiagramPage />} />
    </Routes>,
    { route, me: signedIn },
  )

const graph = () =>
  graphOf({
    diagrams: [
      { id: 1, name: '全体' },
      { id: 2, name: '書斎' },
    ],
    diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 0), onDiagram(1, 40, 50, 2)],
  })

const panel = () => screen.getByRole('complementary', { name: 'パネル' })

describe('DiagramPage（通信がないとき）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    act(() => noteResponse(null))
    localStorage.clear()
  })

  test('控えの内容を、読み取り専用で出す。一覧に入力が無く、帯に「結線図を管理…」が無い。場所を選ぶボタンはある。動かしても送らない', async () => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => cachedJson(graph()) })
    const r = renderAt('/places/1/diagrams/1')
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
    await waitFor(() => expect(within(panel()).queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument())
    // 場所を選ぶボタン（場所のモーダル）は出す
    expect(screen.getByRole('button', { name: '自宅' })).toHaveAttribute('aria-haspopup', 'dialog')
    // 図のメニュー：図は選べるが、管理は無い
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '結線図を選ぶ' })).getAllByRole('link')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: '結線図を管理…' })).not.toBeInTheDocument()
    await r.user.keyboard('{Escape}')
    // 動かしても、位置を送らない（取り直しもしない）
    await r.user.click(screen.getByRole('button', { name: '実物 1 を動かす' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
  })

  test('通信が戻る（次の応答に印が無い）と、いつもの形に戻る（一覧の入力、管理）', async () => {
    let online = false
    stubApi({ 'GET /api/places/1/graph': () => (online ? json(graph()) : cachedJson(graph())) })
    const r = renderAt('/places/1/diagrams/1')
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
    await waitFor(() => expect(within(panel()).queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument())
    online = true
    await act(() => r.client.refetchQueries())
    expect(await within(panel()).findByRole('combobox', { name: '足す' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    expect(screen.getByRole('button', { name: '結線図を管理…' })).toBeInTheDocument()
  })

  test('ブラウザが通信の戻りを知らせる（online）と、取り直して、いつもの形に戻る（やり直すを押さなくても）', async () => {
    let online = false
    stubApi({ 'GET /api/places/1/graph': () => (online ? json(graph()) : cachedJson(graph())) })
    renderAt('/places/1/diagrams/1')
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
    await waitFor(() => expect(within(panel()).queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument())
    online = true
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await within(panel()).findByRole('combobox', { name: '足す' })).toBeInTheDocument()
  })

  test('開いたことのない場所で、ブラウザが通信の戻りを知らせると、取り直して出る', async () => {
    let online = false
    stubApi({ 'GET /api/places/1/graph': () => (online ? json(graph()) : offline()) })
    renderAt('/places/1/diagrams/1')
    expect(await screen.findByRole('alert')).toHaveTextContent('通信がないため、表示できません')
    online = true
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
  })

  test('開いたことのない場所（控えにも無い）：「通信がないため、表示できません」と「やり直す」。戻ってから押すと出る', async () => {
    let online = false
    stubApi({ 'GET /api/places/1/graph': () => (online ? json(graph()) : offline()) })
    const r = renderAt('/places/1/diagrams/1')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('通信がないため、表示できません')
    online = true
    await r.user.click(within(alert).getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
  })

  test('ブラウザが「オフライン」と言っていても、1 回は取りに行き、控えを出す', async () => {
    const { onlineManager } = await import('@tanstack/react-query')
    onlineManager.setOnline(false)
    try {
      const calls = stubApi({ 'GET /api/places/1/graph': () => cachedJson(graph()) })
      renderAt('/places/1/diagrams/1')
      expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
      expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
    } finally {
      onlineManager.setOnline(true)
    }
  })

  test('ブラウザが「オフライン」と言っていて、控えにも無いときも、待ち続けずに「通信がないため、表示できません」', async () => {
    const { onlineManager } = await import('@tanstack/react-query')
    onlineManager.setOnline(false)
    try {
      stubApi({ 'GET /api/places/1/graph': offline })
      renderAt('/places/1/diagrams/1')
      expect(await screen.findByRole('alert')).toHaveTextContent('通信がないため、表示できません')
    } finally {
      onlineManager.setOnline(true)
    }
  })
})
