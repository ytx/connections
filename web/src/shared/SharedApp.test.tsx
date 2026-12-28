import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import App from '../App'
import type { DiagramProps } from '../places/diagram/Diagram'
import type { PlanProps } from '../places/plan/Plan'
import { failure, json, stubApi } from '../test/definitions'
import { connectionOf, graphOf, roomOf } from '../test/places'
import { renderWithProviders } from '../test/render'

// jsdom では React Flow の大きさを測れないので、図はにせものに替える（箱の題名と、選んだものを出す）
vi.mock('../places/diagram/Diagram', () => ({
  default: ({ boxes, selection, onSelectionChange }: DiagramProps) => (
    <div>
      <ul aria-label="にせものの図">
        {boxes.map((b) => (
          <li key={b.itemId}>{b.title}</li>
        ))}
      </ul>
      <p>{`選択 ${selection ? JSON.stringify(selection) : 'なし'}`}</p>
      <button type="button" onClick={() => onSelectionChange({ type: 'item', itemId: boxes[0].itemId })}>
        最初の箱を選ぶ
      </button>
    </div>
  ),
}))
vi.mock('../places/plan/Plan', () => ({
  default: ({ plan }: PlanProps) => <p>{`にせものの配置図 ${plan.room.name}`}</p>,
}))

// 公開リンクの合言葉（32 文字）
const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345'
const SHARED = `GET /api/shared/${TOKEN}`

// 結線図 2 枚（全体、居間）と、結線 1 本の場所
const twoDiagrams = () =>
  graphOf({
    connections: [connectionOf()],
    diagrams: [
      { id: 1, name: '全体' },
      { id: 2, name: '居間' },
    ],
  })

const robots = () => document.head.querySelector('meta[name="robots"]')

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.title = ''
})

describe('公開リンクの画面（/s/{合言葉}）', () => {
  test('開くと、/api/shared/{合言葉} を 1 回だけ読み、最初の結線図へ移る。/api/me などの鍵を使う API は呼ばない', async () => {
    const calls = stubApi({ [SHARED]: () => json(twoDiagrams()) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
    await waitFor(() => expect(r.path()).toBe(`/s/${TOKEN}/diagrams/1`))
    expect(calls.map((c) => c.key)).toEqual([SHARED])
    // 見出しは場所の名前（場所のモーダルを開くボタンにしない）。ページの題名も場所の名前
    expect(screen.getByRole('heading', { level: 1, name: '自宅' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '自宅' })).not.toBeInTheDocument()
    expect(document.title).toBe('自宅')
    // 書き込みの要求（GET 以外）も、ほかの読みも無い
    expect(calls.every((c) => c.key === SHARED)).toBe(true)
  })

  test('帯：ロゴ（リンクにしない）、「読み取り専用」の印、☰ のメニューは無い', async () => {
    stubApi({ [SHARED]: () => json(twoDiagrams()) })
    renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    await screen.findByRole('list', { name: 'にせものの図' })
    const banner = screen.getByRole('banner')
    expect(within(banner).getByText('読み取り専用')).toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: 'メニュー' })).not.toBeInTheDocument()
    expect(within(banner).queryByRole('link', { name: /Connections/ })).not.toBeInTheDocument()
    expect(within(banner).getAllByRole('img', { name: 'Connections' }).length).toBeGreaterThan(0)
  })

  test('図の切り替えのリンクは、どれも /s/{合言葉}/… の道', async () => {
    stubApi({ [SHARED]: () => json(twoDiagrams()) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    await screen.findByRole('list', { name: 'にせものの図' })
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('href', `/s/${TOKEN}`)
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('href', `/s/${TOKEN}/plan`)
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    const links = within(screen.getByRole('list', { name: '結線図を選ぶ' })).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual([`/s/${TOKEN}/diagrams/1`, `/s/${TOKEN}/diagrams/2`])
    // 管理（結線図を管理…）は出さない
    expect(screen.queryByRole('button', { name: '結線図を管理…' })).not.toBeInTheDocument()
    await r.user.click(links[1])
    await waitFor(() => expect(r.path()).toBe(`/s/${TOKEN}/diagrams/2`))
  })

  test('開いている間、検索に載せない指定（meta robots noindex）を足し、離れたら外す', async () => {
    stubApi({ [SHARED]: () => json(twoDiagrams()) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    await screen.findByRole('list', { name: 'にせものの図' })
    expect(robots()).toHaveAttribute('content', 'noindex')
    r.unmount()
    expect(robots()).toBeNull()
  })

  test('箱を選ぶと詳細が出る。変える操作（名前の欄、載せる、外す）は無い', async () => {
    stubApi({ [SHARED]: () => json(twoDiagrams()) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    await screen.findByRole('list', { name: 'にせものの図' })
    await r.user.click(screen.getByRole('button', { name: '最初の箱を選ぶ' }))
    expect(screen.getByText(/^選択 .*"itemId":1/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /外す|この図に載せる|実物を消す/ })).not.toBeInTheDocument()
  })

  test('無効な・まちがった合言葉（404）は「このリンクは、無効になったか、まちがっています」', async () => {
    const calls = stubApi({ [SHARED]: () => failure(404, 'NOT_FOUND') })
    renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    expect(await screen.findByRole('alert')).toHaveTextContent('このリンクは、無効になったか、まちがっています')
    expect(calls.map((c) => c.key)).toEqual([SHARED])
    expect(screen.queryByRole('button', { name: 'メニュー' })).not.toBeInTheDocument()
  })

  test('つながらないときは、場所の画面と同じ文と「やり直す」。押すと読み直す', async () => {
    let fail = true
    stubApi({ [SHARED]: () => (fail ? failure(500, 'INTERNAL') : json(twoDiagrams())) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByRole('button', { name: 'やり直す' })).toBeInTheDocument()
    fail = false
    await r.user.click(within(alert).getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
  })

  test('結線図が無く、部屋がある場所は、配置図（最初の部屋）へ移る', async () => {
    stubApi({ [SHARED]: () => json(graphOf({ diagrams: [], diagram_items: [], rooms: [roomOf({ id: 4 })] })) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    expect(await screen.findByText('にせものの配置図 書斎')).toBeInTheDocument()
    await waitFor(() => expect(r.path()).toBe(`/s/${TOKEN}/plan/4`))
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('banner')).toHaveTextContent('読み取り専用')
  })

  test('結線図も部屋も無い場所は「まだ何もありません」（作るボタンは無い）', async () => {
    stubApi({ [SHARED]: () => json(graphOf({ diagrams: [], diagram_items: [], rooms: [] })) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}` })
    expect(await screen.findByText('まだ何もありません')).toBeInTheDocument()
    expect(r.path()).toBe(`/s/${TOKEN}`)
    expect(screen.queryByRole('button', { name: /作る/ })).not.toBeInTheDocument()
    // 図・部屋のメニューも、項目が無いので出さない
    expect(screen.queryByRole('button', { name: /^結線図を選ぶ/ })).not.toBeInTheDocument()
  })

  test('配置図の道（/s/{合言葉}/plan）を直接開くと、最初の部屋へ移る。部屋が無ければ「部屋は、まだありません」', async () => {
    stubApi({ [SHARED]: () => json(graphOf({ rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間' })] })) })
    const r = renderWithProviders(<App />, { route: `/s/${TOKEN}/plan` })
    expect(await screen.findByText('にせものの配置図 書斎')).toBeInTheDocument()
    expect(r.path()).toBe(`/s/${TOKEN}/plan/4`)
    await r.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    const links = within(screen.getByRole('list', { name: '部屋を選ぶ' })).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual([`/s/${TOKEN}/plan/4`, `/s/${TOKEN}/plan/5`])
    r.unmount()
    stubApi({ [SHARED]: () => json(graphOf()) })
    renderWithProviders(<App />, { route: `/s/${TOKEN}/plan` })
    expect(await screen.findByText('部屋は、まだありません')).toBeInTheDocument()
  })
})
