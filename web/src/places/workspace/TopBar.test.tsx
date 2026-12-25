import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { json, signedIn, stubApi } from '../../test/definitions'
import { renderWithProviders } from '../../test/render'
import TopBar from './TopBar'

function renderBar() {
  const calls = stubApi({
    'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
    'POST /api/auth/logout': () => json({ ok: true }),
  })
  const r = renderWithProviders(
    <>
      <TopBar placeId={3} placeName="自宅" current="diagram" />
      <button type="button">外のボタン</button>
    </>,
    { route: '/places/3', me: signedIn },
  )
  return { ...r, calls }
}

describe('TopBar', () => {
  test('帯（navigation「場所」）に、一覧へ戻るリンク、場所の名前、結線図と配置図', () => {
    renderBar()
    const bar = screen.getByRole('navigation', { name: '場所' })
    expect(within(bar).getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
    expect(within(bar).getByRole('heading', { level: 1, name: '自宅' })).toBeInTheDocument()
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan')
    expect(within(bar).getByRole('link', { name: '配置図' })).not.toHaveAttribute('aria-current')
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
