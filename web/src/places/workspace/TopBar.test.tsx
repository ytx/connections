import { fireEvent, screen, waitFor, within } from '@testing-library/react'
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
  test('帯（navigation「場所」）に、一覧へ戻るリンク、場所の名前、「結線図」のリンク、「配置図」の選び', () => {
    renderBar()
    const bar = screen.getByRole('navigation', { name: '場所' })
    expect(within(bar).getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
    expect(within(bar).getByRole('heading', { level: 1, name: '自宅' })).toBeInTheDocument()
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/3')
    const select = within(bar).getByRole('combobox', { name: '配置図' })
    expect(select).not.toHaveAttribute('aria-current')
    // 結線図のページでは、どの部屋も選んでいない（選ぶと、その部屋へ移る）
    expect(select).toHaveDisplayValue('選ぶ')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['書斎', '居間'])
  })

  test('結線図のページで、部屋を選ぶと、その部屋の配置図へ移る', async () => {
    const r = renderBar()
    await r.user.selectOptions(screen.getByRole('combobox', { name: '配置図' }), '居間')
    expect(r.path()).toBe('/places/3/plan/5')
  })

  test('配置図のページ：選びに aria-current と、いまの部屋。「結線図」のリンクには印が無い。ほかの部屋を選ぶと移る', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const select = screen.getByRole('combobox', { name: '配置図' })
    expect(select).toHaveAttribute('aria-current', 'page')
    expect(select).toHaveDisplayValue('書斎')
    expect(screen.getByRole('link', { name: '結線図' })).not.toHaveAttribute('aria-current')
    await r.user.selectOptions(select, '居間')
    expect(r.path()).toBe('/places/3/plan/5')
  })

  test('矢印キーで選びを動かしただけでは移らない。Enter で移る。移らずに離れると、いまの値に戻る', () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const select = screen.getByRole('combobox', { name: '配置図' })
    // 閉じた選びで矢印キーを押すと、ブラウザは、押している間に値を替えて change を送る
    fireEvent.keyDown(select, { key: 'ArrowDown' })
    fireEvent.change(select, { target: { value: '5' } })
    fireEvent.keyUp(select, { key: 'ArrowDown' })
    expect(r.path()).toBe('/places/3/plan/4')
    expect(select).toHaveDisplayValue('居間')
    fireEvent.blur(select)
    expect(select).toHaveDisplayValue('書斎')
    fireEvent.keyDown(select, { key: 'ArrowDown' })
    fireEvent.change(select, { target: { value: '5' } })
    fireEvent.keyUp(select, { key: 'ArrowDown' })
    fireEvent.keyDown(select, { key: 'Enter' })
    expect(r.path()).toBe('/places/3/plan/5')
  })

  test('部屋が無いときは「（なし）」。結線図のページで選ぶと、配置図の入口へ移る', async () => {
    const r = renderBar({ rooms: [] })
    const select = screen.getByRole('combobox', { name: '配置図' })
    expect(select).toHaveDisplayValue('（なし）')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['（なし）'])
    await r.user.selectOptions(select, within(select).getByRole('option', { name: '（なし）' }))
    expect(r.path()).toBe('/places/3/plan')
  })

  test('配置図の入口（部屋が無い）では、「（なし）」に aria-current', () => {
    renderBar({ current: 'plan', rooms: [], route: '/places/3/plan' })
    const select = screen.getByRole('combobox', { name: '配置図' })
    expect(select).toHaveAttribute('aria-current', 'page')
    expect(select).toHaveDisplayValue('（なし）')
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
