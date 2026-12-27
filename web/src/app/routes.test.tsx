import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { AppRoutes } from './routes'

// 結線図のページの分を取れなかったとき（オフライン、デプロイで古い分が消えた）
vi.mock('../places/DiagramPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

afterEach(() => vi.restoreAllMocks())

describe('/places/:id の読み込みの失敗', () => {
  test('「図を表示できませんでした」と「読み込み直す」。枠（ロゴとアバターのメニュー）は残る', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stubApi({ 'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }) })
    renderWithProviders(<AppRoutes />, { route: '/places/1', me: signedIn })
    expect(await screen.findByRole('alert')).toHaveTextContent('図を表示できませんでした')
    expect(screen.getByRole('button', { name: '読み込み直す' })).toBeInTheDocument()
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Connections（図へ戻る）' })).toBeInTheDocument()
    expect(within(banner).getByRole('button', { name: 'アカウントのメニュー' })).toBeInTheDocument()
  })
})
