import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { graphOf, placeOf } from '../test/places'
import { renderWithProviders } from '../test/render'
import { placeKeys } from './api'
import PlacePage from './PlacePage'
import PlacesPage from './PlacesPage'

const two = () => [placeOf({ id: 1, name: '自宅', item_count: 3 }), placeOf({ id: 2, name: '事務所', item_count: 0 })]

const rowOf = async (name: string) => {
  const items = await screen.findAllByRole('listitem')
  const row = items.find((li) => within(li).queryByText(name) !== null)
  if (!row) throw new Error(`行が無い: ${name}`)
  return row
}

describe('PlacesPage', () => {
  test('一覧は、名前（結線図へのリンク）と実物の数。作るフォームもある', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    expect(await screen.findByRole('heading', { name: '場所' })).toBeInTheDocument()
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByRole('link', { name: '自宅' })).toHaveAttribute('href', '/places/1')
    expect(items[0]).toHaveTextContent('実物 3 個')
    expect(within(items[1]).getByRole('link', { name: '事務所' })).toHaveAttribute('href', '/places/2')
    expect(items[1]).toHaveTextContent('実物 0 個')
    expect(screen.getByRole('textbox', { name: '場所の名前' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '場所を作る' })).toBeInTheDocument()
    expect(screen.queryByText('場所を作ると、機器を置いて、つなげます')).not.toBeInTheDocument()
  })

  test('0 件なら、案内の文と、作るフォーム', async () => {
    stubApi({ 'GET /api/places': () => json({ places: [] }) })
    renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    expect(await screen.findByText('場所を作ると、機器を置いて、つなげます')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '場所の名前' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '場所を作る' })).toBeInTheDocument()
  })

  test('作ると、その場所の結線図へ進み、一覧を古い扱いにする', async () => {
    let lists = 0
    const calls = stubApi({
      'GET /api/places': () => {
        lists++
        return json({ places: lists === 1 ? [] : [placeOf({ id: 5, name: '事務所' })] })
      },
      'POST /api/places': () => json({ place: placeOf({ id: 5, name: '事務所' }) }, 201),
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    await r.user.type(await screen.findByRole('textbox', { name: '場所の名前' }), '事務所')
    await r.user.click(screen.getByRole('button', { name: '場所を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/5'))
    expect(calls.find((c) => c.key === 'POST /api/places')?.body).toEqual({ name: '事務所' })
    await waitFor(() => expect(lists).toBe(2))
  })

  test('作るのが 422 なら、欄に文を出す。ページに残る', async () => {
    stubApi({
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places': () =>
        json({ error: { code: 'VALIDATION', message: 'x', fields: { name: '名前を入れてください' } } }, 422),
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    await r.user.click(await screen.findByRole('button', { name: '場所を作る' }))
    const input = screen.getByRole('textbox', { name: '場所の名前' })
    expect(await screen.findByText('名前を入れてください')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('名前を入れてください')
    expect(r.path()).toBe('/places')
  })

  test('作るのが 409 TOO_MANY なら「場所は 20 個までです」', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'POST /api/places': () => failure(409, 'TOO_MANY'),
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    await r.user.type(await screen.findByRole('textbox', { name: '場所の名前' }), '倉庫')
    await r.user.click(screen.getByRole('button', { name: '場所を作る' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('場所は 20 個までです')
    expect(r.path()).toBe('/places')
  })

  test('作るを続けて 2 回押しても、送るのは 1 回。送り終わるまで押せない', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    await r.user.type(await screen.findByRole('textbox', { name: '場所の名前' }), '事務所')
    const button = screen.getByRole('button', { name: '場所を作る' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toBeDisabled())
    expect(calls.filter((c) => c.key === 'POST /api/places')).toHaveLength(1)
    await act(async () => finish(failure(409, 'TOO_MANY')))
    await waitFor(() => expect(button).toBeEnabled())
  })

  test('名前を変える：その行が欄になり、保存すると PUT して、元の表示に戻る', async () => {
    let renamed = false
    const calls = stubApi({
      'GET /api/places': () =>
        json({ places: renamed ? [placeOf({ id: 1, name: '実家', item_count: 3 }), two()[1]] : two() }),
      'PUT /api/places/1': () => {
        renamed = true
        return json({ place: placeOf({ id: 1, name: '実家', item_count: 3 }) })
      },
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '名前を変える' }))
    const input = within(row).getByRole('textbox', { name: '新しい名前' })
    expect(input).toHaveValue('自宅')
    expect(input).toHaveFocus()
    // ほかの行は、そのまま
    expect(within(await rowOf('事務所')).getByRole('link', { name: '事務所' })).toBeInTheDocument()
    await r.user.clear(input)
    await r.user.type(input, '実家')
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('link', { name: '実家' })).toHaveAttribute('href', '/places/1')
    expect(screen.queryByRole('textbox', { name: '新しい名前' })).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/places/1')?.body).toEqual({ name: '実家' })
  })

  test('名前を変えるのが 422 なら、その欄に文を出し、欄のまま', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'PUT /api/places/1': () =>
        json({ error: { code: 'VALIDATION', message: 'x', fields: { name: '名前は 60 文字以内で入れてください' } } }, 422),
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '名前を変える' }))
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    const input = within(row).getByRole('textbox', { name: '新しい名前' })
    await waitFor(() => expect(input).toHaveAccessibleDescription('名前は 60 文字以内で入れてください'))
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })

  test('名前を変えるのを「やめる」と、送らずに元の表示に戻る', async () => {
    const calls = stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '名前を変える' }))
    await r.user.type(within(row).getByRole('textbox', { name: '新しい名前' }), 'あ')
    await r.user.click(within(row).getByRole('button', { name: 'やめる' }))
    expect(within(row).getByRole('link', { name: '自宅' })).toBeInTheDocument()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places'])
  })

  test('消す：実物の数を伝えて確かめてから消す。一覧を古い扱いにし、その場所の graph は捨てる', async () => {
    let removed = false
    const calls = stubApi({
      'GET /api/places': () => json({ places: removed ? [two()[1]] : two() }),
      'DELETE /api/places/1': () => {
        removed = true
        return json({ ok: true })
      },
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    r.client.setQueryData(placeKeys.graph(1), graphOf())
    r.client.setQueryData(placeKeys.graph(2), graphOf({ place: { id: 2, name: '事務所' } }))
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '削除する' }))
    expect(within(row).getByText('この場所の実物 3 個と、その結線も消えます')).toBeInTheDocument()
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: '自宅' })).not.toBeInTheDocument())
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(r.client.getQueryData(placeKeys.graph(1))).toBeUndefined()
    expect(r.client.getQueryData(placeKeys.graph(2))).toBeDefined()
  })

  test('実物が 0 個の場所を消すときの確かめは「この場所を消します」', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    const row = await rowOf('事務所')
    await r.user.click(within(row).getByRole('button', { name: '削除する' }))
    expect(within(row).getByText('この場所を消します')).toBeInTheDocument()
  })

  test('消すのを「やめる」と、送らない', async () => {
    const calls = stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '削除する' }))
    await r.user.click(within(row).getByRole('button', { name: 'やめる' }))
    expect(within(row).queryByText('この場所の実物 3 個と、その結線も消えます')).not.toBeInTheDocument()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places'])
  })

  test('消すのに失敗したら、その行に文を出し、確かめの欄のまま', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'DELETE /api/places/1': () => {
        throw new TypeError('network')
      },
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '削除する' }))
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('サーバにつながりません')
    expect(within(row).getByRole('button', { name: '削除を確定する' })).toBeEnabled()
  })

  test('一覧の取得に失敗したら、文と「やり直す」。押すと取り直す', async () => {
    let fail = true
    stubApi({
      'GET /api/places': () => {
        if (fail) throw new TypeError('network')
        return json({ places: two() })
      },
    })
    const r = renderWithProviders(<PlacesPage />, { route: '/places', me: signedIn })
    expect(await screen.findByText('サーバにつながりません')).toBeInTheDocument()
    fail = false
    await r.user.click(screen.getByRole('button', { name: 'やり直す' }))
    expect(await screen.findAllByRole('listitem')).toHaveLength(2)
  })
})

describe('PlacePage（仮）', () => {
  const renderAt = (route: string) =>
    renderWithProviders(
      <Routes>
        <Route path="/places/:id" element={<PlacePage />} />
      </Routes>,
      { route, me: signedIn },
    )

  test('場所の名前と「結線図は、まだありません」', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf()) })
    renderAt('/places/1')
    expect(await screen.findByRole('heading', { name: '自宅' })).toBeInTheDocument()
    expect(screen.getByText('結線図は、まだありません')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
  })

  test('無い場所（404）は「見つかりません」', async () => {
    stubApi({ 'GET /api/places/9/graph': () => failure(404, 'NOT_FOUND') })
    renderAt('/places/9')
    expect(await screen.findByRole('heading', { name: '見つかりません' })).toBeInTheDocument()
  })

  test('数でない id は、問い合わせずに「見つかりません」', async () => {
    const calls = stubApi({})
    renderAt('/places/abc')
    expect(await screen.findByRole('heading', { name: '見つかりません' })).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })
})
