import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { placeOf } from '../test/places'
import { renderWithProviders } from '../test/render'
import { createQueryClient } from './queryClient'
import { meKey } from './useMe'
import Landing from './Landing'
import { writeLast } from './lastOpened'
import { useModal } from './useModal'

// 送り先の代わり（着いたことだけを出す）
function Arrived() {
  return <p>着いた</p>
}

// 場所がないときの「場所を選ぶ」が開くモーダルの代わり（?m= を読むだけ）
function ModalProbe() {
  const { current } = useModal()
  return current ? <p>{`モーダル ${current.kind}`}</p> : null
}

function renderLanding(route: string) {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/places" element={<Landing modal={{ kind: 'places' }} />} />
        <Route path="/account" element={<Landing modal={{ kind: 'settings' }} />} />
        <Route path="/places/:id/*" element={<Arrived />} />
      </Routes>
      <ModalProbe />
    </>,
    { route, me: signedIn },
  )
}

const places = [
  placeOf({ id: 1, name: '自宅', updated_at: '2026-01-01T12:00:00Z' }),
  placeOf({ id: 2, name: '実家', updated_at: '2026-03-01T12:00:00Z' }),
  placeOf({ id: 3, name: '事務所', updated_at: '2026-02-01T12:00:00Z' }),
]

describe('Landing（最後に開いていた図へ送る）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('読み込み中…の後、最後に開いていた図へ（置き換えで移る）', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    writeLast({ place: 3, view: 'plan', id: 9 })
    const r = renderLanding('/')
    expect(screen.getByText('読み込み中…')).toBeInTheDocument()
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/3/plan/9')
  })

  test('最後の図の id が無ければ、その場所の、その見方の入口へ', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    writeLast({ place: 1, view: 'diagram', id: null })
    const r = renderLanding('/')
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/1')
  })

  test('最後の場所が一覧に無い（消えた）ときは、いちばん新しく変えた場所の、結線図の入口へ', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    writeLast({ place: 99, view: 'plan', id: 4 })
    const r = renderLanding('/')
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/2')
  })

  test('変えた時刻が同じなら、後に作った場所（id の大きいほう）へ', async () => {
    stubApi({
      'GET /api/places': () =>
        json({ places: [placeOf({ id: 4, updated_at: '2026-03-01T12:00:00Z' }), placeOf({ id: 7, updated_at: '2026-03-01T12:00:00Z' }), placeOf({ id: 5, updated_at: '2026-03-01T12:00:00Z' })] }),
    })
    const r = renderLanding('/')
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/7')
  })

  test('覚えていない・読めないときも、いちばん新しく変えた場所へ', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    localStorage.setItem('cx.last', '{壊れた')
    const r = renderLanding('/')
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/2')
  })

  test('/account は ?m=settings、/places は ?m=places を付ける', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    writeLast({ place: 3, view: 'diagram', id: 5 })
    const a = renderLanding('/account')
    await screen.findByText('着いた')
    expect(a.path()).toBe('/places/3/diagrams/5?m=settings')
    a.unmount()
    const p = renderLanding('/places')
    await screen.findByText('着いた')
    expect(p.path()).toBe('/places/3/diagrams/5?m=places')
  })

  test('いまの URL の ?m= も、送り先に付ける。読めない ?m= は付けない', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    const a = renderLanding('/?m=settings')
    await screen.findByText('着いた')
    expect(a.path()).toBe('/places/2?m=settings')
    a.unmount()
    const b = renderLanding('/?m=nothing')
    await screen.findByText('着いた')
    expect(b.path()).toBe('/places/2')
  })

  test('前に読んだ一覧が残っていても、読み直してから送る（別のタブで消された場所へ送らない）', async () => {
    stubApi({ 'GET /api/places': () => json({ places: [places[0]] }) })
    writeLast({ place: 2, view: 'diagram', id: null })
    const r = renderWithProviders(
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/places/:id/*" element={<Arrived />} />
      </Routes>,
      { route: '/', me: signedIn },
    )
    // 古い一覧（場所 2 がある）
    r.client.setQueryData(['places', 'list'], places)
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/1')
  })

  test('場所の一覧の読み込みが失敗したら、誤りの文と、やり直すボタン。押すと読み直して送る', async () => {
    let fail = true
    stubApi({ 'GET /api/places': () => (fail ? failure(500, 'INTERNAL') : json({ places })) })
    const r = renderLanding('/')
    expect(await screen.findByRole('alert')).toHaveTextContent('エラーが起きました')
    fail = false
    await r.user.click(screen.getByRole('button', { name: 'やり直す' }))
    await screen.findByText('着いた')
    expect(r.path()).toBe('/places/2')
  })

  test('場所が 0 件のとき：落ちずに「場所がありません」と、場所のモーダルを開くボタン', async () => {
    stubApi({ 'GET /api/places': () => json({ places: [] }) })
    writeLast({ place: 1, view: 'diagram', id: null })
    const r = renderLanding('/')
    expect(await screen.findByText('場所がありません')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '場所を作る' }))
    expect(r.path()).toBe('/?m=places')
    expect(screen.getByText('モーダル places')).toBeInTheDocument()
  })

  test('場所が 0 件のとき：/account・/places は、/ の上でモーダルを開く（置き換えで移る）', async () => {
    stubApi({ 'GET /api/places': () => json({ places: [] }) })
    const r = renderLanding('/account')
    expect(await screen.findByText('モーダル settings')).toBeInTheDocument()
    expect(r.path()).toBe('/?m=settings')
    expect(screen.getByText('場所がありません')).toBeInTheDocument()
  })

  test('置き換えで移る：「戻る」で / に戻らず、その前のページへ戻る', async () => {
    stubApi({ 'GET /api/places': () => json({ places }) })
    const client = createQueryClient()
    client.setQueryDefaults(meKey, { staleTime: Infinity })
    client.setQueryData(meKey, signedIn)
    function Back() {
      const navigate = useNavigate()
      const { pathname } = useLocation()
      return (
        <button type="button" onClick={() => void navigate(-1)}>
          {`戻る ${pathname}`}
        </button>
      )
    }
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/before', '/']} initialIndex={1}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/before" element={<p>前のページ</p>} />
            <Route path="/places/:id/*" element={<Arrived />} />
          </Routes>
          <Back />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('着いた')
    expect(screen.getByRole('button', { name: '戻る /places/2' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: '戻る /places/2' }))
    expect(await screen.findByText('前のページ')).toBeInTheDocument()
  })
})
