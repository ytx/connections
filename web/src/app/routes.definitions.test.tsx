import { screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { detailOf, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { AppRoutes } from './routes'

afterEach(() => vi.restoreAllMocks())

// 定義の登録・変更・取り込みのページは、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
describe('定義の登録・変更・取り込みのページ', () => {
  test('/definitions/new：読み込み中の後に、登録のフォームが出る', async () => {
    stubApi({})
    renderWithProviders(<AppRoutes />, { route: '/definitions/new', me: signedIn })
    expect(await screen.findByRole('heading', { name: '定義を登録' })).toBeInTheDocument()
  })

  test('/definitions/1/edit：読み込み中の後に、変更のフォームが出る', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    renderWithProviders(<AppRoutes />, { route: '/definitions/1/edit', me: signedIn })
    expect(await screen.findByRole('heading', { name: '定義を変更' })).toBeInTheDocument()
  })

  test('/definitions/1/merge：読み込み中の後に、取り込みのページが出る（相手の指定が無いときの案内）', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    renderWithProviders(<AppRoutes />, { route: '/definitions/1/merge', me: signedIn })
    expect(await screen.findByText('相手の定義が、指定されていません')).toBeInTheDocument()
  })
})
