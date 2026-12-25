import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { AppRoutes } from './routes'

// 配置図のページの分を取れなかったとき（オフライン、デプロイで古い分が消えた）
vi.mock('../places/plan/PlanPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

afterEach(() => vi.restoreAllMocks())

describe('/places/:id/plan の読み込みの失敗', () => {
  test.each(['/places/1/plan', '/places/1/plan/4'])('%s：「図を表示できませんでした」と「読み込み直す」', async (route) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stubApi({ 'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }) })
    renderWithProviders(<AppRoutes />, { route, me: signedIn })
    expect(await screen.findByRole('alert')).toHaveTextContent('図を表示できませんでした')
    expect(screen.getByRole('button', { name: '読み込み直す' })).toBeInTheDocument()
  })
})
