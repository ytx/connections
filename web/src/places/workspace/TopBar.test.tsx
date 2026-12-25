import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { json, signedIn, stubApi } from '../../test/definitions'
import { renderWithProviders } from '../../test/render'
import TopBar from './TopBar'

type Bar = { current?: 'diagram' | 'plan'; rooms?: { id: number; name: string }[]; roomId?: number | null; route?: string }

function renderBar({ current = 'diagram', rooms = [{ id: 4, name: '書斎' }, { id: 5, name: '居間' }], roomId = null, route = '/places/3' }: Bar = {}) {
  const calls = stubApi({
    'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
    'POST /api/auth/logout': () => json({ ok: true }),
  })
  const r = renderWithProviders(
    <>
      <TopBar placeId={3} placeName="自宅" current={current} rooms={rooms} roomId={roomId} />
      <button type="button">外のボタン</button>
    </>,
    { route, me: signedIn },
  )
  return { ...r, calls }
}

describe('TopBar', () => {
  test('帯（navigation「場所」）に、一覧へ戻るリンク、場所の名前、「結線図」と「配置図」のリンク。結線図のページでは、部屋のメニューを出さない', () => {
    renderBar()
    const bar = screen.getByRole('navigation', { name: '場所' })
    expect(within(bar).getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
    expect(within(bar).getByRole('heading', { level: 1, name: '自宅' })).toBeInTheDocument()
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/3')
    expect(within(bar).getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan')
    expect(within(bar).getByRole('link', { name: '配置図' })).not.toHaveAttribute('aria-current')
    expect(within(bar).queryByRole('button', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('配置図のページ：「配置図」に aria-current。部屋のメニューのボタンは、いまの部屋の名前（名前は「部屋を選ぶ」）', () => {
    renderBar({ current: 'plan', roomId: 5, route: '/places/3/plan/5' })
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '結線図' })).not.toHaveAttribute('aria-current')
    const button = screen.getByRole('button', { name: '部屋を選ぶ' })
    expect(button).toHaveTextContent('居間')
    expect(button).toHaveAttribute('aria-haspopup', 'true')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('部屋のメニューを開くと、部屋のリンクが並ぶ（いまの部屋に aria-current）。押すと移り、閉じる', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const button = screen.getByRole('button', { name: '部屋を選ぶ' })
    await r.user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('list', { name: '部屋を選ぶ' })
    const links = within(list).getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('aria-current')])).toEqual([
      ['書斎', '/places/3/plan/4', 'page'],
      ['居間', '/places/3/plan/5', null],
    ])
    await r.user.click(links[1])
    expect(r.path()).toBe('/places/3/plan/5')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('部屋のメニュー：矢印キーで項目を移る。Esc で閉じてボタンへ戻る。外を押すと閉じる', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const button = screen.getByRole('button', { name: '部屋を選ぶ' })
    button.focus()
    await r.user.keyboard('{Enter}')
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '書斎' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '居間' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '書斎' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}')
    expect(screen.getByRole('link', { name: '居間' })).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(r.path()).toBe('/places/3/plan/4')
    await r.user.click(button)
    expect(screen.getByRole('list', { name: '部屋を選ぶ' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '外のボタン' }))
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('部屋が 1 つだけでも、メニューを出す。無い部屋を開いているときのボタンは「部屋を選ぶ」', () => {
    renderBar({ current: 'plan', rooms: [{ id: 4, name: '書斎' }], roomId: 99, route: '/places/3/plan/99' })
    expect(screen.getByRole('button', { name: '部屋を選ぶ' })).toHaveTextContent('部屋を選ぶ')
  })

  test('部屋が 1 つも無いとき（配置図の入口）は、メニューを出さない', () => {
    renderBar({ current: 'plan', rooms: [], route: '/places/3/plan' })
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('button', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('全体のメニュー：開くと、アプリの名前、場所・定義・探す・アカウント、ログアウト。Esc で閉じ、ボタンへ戻る', async () => {
    const r = renderBar()
    const button = screen.getByRole('button', { name: 'メニュー' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
    await r.user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const nav = screen.getByRole('navigation', { name: 'メニュー' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['場所', '定義', '探す', 'アカウント'])
    expect(screen.getByRole('link', { name: 'connections' })).toHaveAttribute('href', '/places')
    expect(screen.getByRole('button', { name: 'ログアウト' })).toBeInTheDocument()
    await r.user.keyboard('{Tab}')
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  test('キーボード（Enter）で開き、外を押すと閉じる', async () => {
    const r = renderBar()
    screen.getByRole('button', { name: 'メニュー' }).focus()
    await r.user.keyboard('{Enter}')
    expect(screen.getByRole('navigation', { name: 'メニュー' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '外のボタン' }))
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
  })

  test('メニューのリンクで移ると閉じる', async () => {
    const r = renderBar()
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    await r.user.click(screen.getByRole('link', { name: '定義' }))
    expect(r.path()).toBe('/definitions')
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
  })

  test('ログアウト → ログアウトの API を呼ぶ', async () => {
    const r = renderBar()
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    await r.user.click(screen.getByRole('button', { name: 'ログアウト' }))
    await waitFor(() => expect(r.calls.map((c) => c.key)).toContain('POST /api/auth/logout'))
  })
})
