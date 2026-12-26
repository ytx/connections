import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { AppRoutes } from './routes'

// 定義のページの分を取れなかったとき（オフライン、デプロイで古い分が消えた）
vi.mock('../definitions/DefinitionFormPage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})
vi.mock('../definitions/MergePage', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

afterEach(() => vi.restoreAllMocks())

describe('定義のページの読み込みの失敗', () => {
  test.each(['/definitions/new', '/definitions/1/edit', '/definitions/1/merge'])(
    '%s：「ページを表示できませんでした」と「読み込み直す」',
    async (route) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      stubApi({ 'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }) })
      renderWithProviders(<AppRoutes />, { route, me: signedIn })
      expect(await screen.findByRole('alert')).toHaveTextContent('ページを表示できませんでした')
      expect(screen.getByRole('button', { name: '読み込み直す' })).toBeInTheDocument()
    },
  )
})
