import { screen } from '@testing-library/react'
import { Link, useParams } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { AppRoutes } from './routes'

// 場所 1 では描画の中で誤りになり、ほかの場所では描けるページ
vi.mock('../places/DiagramPage', () => ({
  default: function FakeDiagramPage() {
    const id = useParams().id
    if (id === '1') throw new Error('描画の誤り')
    return <h1>{`場所 ${id}`}</h1>
  },
}))

afterEach(() => vi.restoreAllMocks())

describe('/places/:id の誤りの受け止め', () => {
  test('場所 1 で誤りになった後、場所 2 へ直接移ると、誤りの表示が消えて場所 2 を描く', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stubApi({ 'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }) })
    const r = renderWithProviders(
      <>
        <AppRoutes />
        <Link to="/places/2">場所 2 へ</Link>
      </>,
      { route: '/places/1', me: signedIn },
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('図を表示できませんでした')
    await r.user.click(screen.getByRole('link', { name: '場所 2 へ' }))
    expect(await screen.findByRole('heading', { name: '場所 2' })).toBeInTheDocument()
    expect(screen.queryByText('図を表示できませんでした')).not.toBeInTheDocument()
  })
})
