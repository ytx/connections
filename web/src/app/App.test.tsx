import { MutationObserver } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { apiFetch } from '../api/client'
import type { Me } from '../api/session'
import App from '../App'
import { renderWithProviders } from '../test/render'

const user = { id: 1, email: 'user@example.com', name: '利用者', picture_url: null }
const signedIn: Me = { user, google_client_id: '', dev_login: false }
const signedOut: Me = { user: null, google_client_id: '', dev_login: false }

type Handler = () => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// 「METHOD /api/...」ごとに応答を決めた fetch のにせもの。呼ばれた順に記録する
function stubApi(handlers: Record<string, Handler>) {
  const calls: string[] = []
  const all: Record<string, Handler> = {
    'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
    // /definitions を開くと、一覧のページが自分の定義を問い合わせる
    'GET /api/definitions': () => json({ definitions: [] }),
    // / と /places を開くと、場所の一覧を問い合わせる
    'GET /api/places': () => json({ places: [] }),
    ...handlers,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(input)}`
      calls.push(key)
      const h = all[key]
      if (!h) throw new Error(`想定していない要求: ${key}`)
      return h()
    }),
  )
  return calls
}

describe('App', () => {
  test('ログインしていなければ、深いパスでもログインの画面。パスは変わらない', async () => {
    stubApi({ 'GET /api/me': () => json(signedOut) })
    const r = renderWithProviders(<App />, { route: '/definitions/5' })
    expect(await screen.findByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(r.path()).toBe('/definitions/5')
  })

  test('起動したら「確認中…」。ログインしていれば / は /places に移り、「場所」が今のページ', async () => {
    stubApi({ 'GET /api/me': () => json(signedIn) })
    const r = renderWithProviders(<App />, { route: '/' })
    expect(screen.getByText('確認中…')).toBeInTheDocument()
    // 移った後の状態を待つ（移る前のナビを拾わないように）
    await screen.findByRole('link', { name: '場所', current: 'page' })
    expect(r.path()).toBe('/places')
    // ナビの並び
    const nav = screen.getByRole('navigation', { name: 'メニュー' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['場所', '定義', '探す', 'アカウント'])
    expect(screen.getByRole('link', { name: '定義' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: '探す' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'アカウント' })).not.toHaveAttribute('aria-current')
    expect(await screen.findByText('release: r1')).toBeInTheDocument()
  })

  test('知らないパスは「ページが見つかりません」と、定義の一覧へのリンク', async () => {
    stubApi({})
    renderWithProviders(<App />, { route: '/nowhere', me: signedIn })
    expect(await screen.findByRole('heading', { name: 'ページが見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '定義の一覧へ' })).toHaveAttribute('href', '/definitions')
    await screen.findByText('release: r1')
  })

  test('/account に名前とメールアドレス。ログアウトするとログインの画面になり、ほかの問い合わせは捨てる', async () => {
    const calls = stubApi({ 'POST /api/auth/logout': () => json({ ok: true }) })
    const r = renderWithProviders(<App />, { route: '/account', me: signedIn })
    expect(await screen.findByText('利用者')).toBeInTheDocument()
    expect(screen.getByText('user@example.com')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'アカウント' })).toHaveAttribute('aria-current', 'page')
    await screen.findByText('release: r1')
    r.client.setQueryData(['definitions', 'list'], ['前の利用者のデータ'])

    await r.user.click(screen.getByRole('button', { name: 'ログアウト' }))

    expect(await screen.findByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
    expect(calls).toContain('POST /api/auth/logout')
    expect(r.path()).toBe('/account')
    await waitFor(() => expect(r.client.getQueryData(['definitions', 'list'])).toBeUndefined())
    expect(r.client.getQueryData(['me'])).toEqual(signedOut)
  })

  test('退会しても、ログインの画面になり、ほかの問い合わせは捨てる', async () => {
    const calls = stubApi({ 'DELETE /api/me': () => json({ ok: true }) })
    const r = renderWithProviders(<App />, { route: '/account', me: signedIn })
    await screen.findByText('release: r1')
    r.client.setQueryData(['definitions', 'list'], ['前の利用者のデータ'])

    await r.user.click(screen.getByRole('button', { name: '退会する' }))
    await r.user.click(screen.getByRole('button', { name: '退会を確定する' }))

    expect(await screen.findByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
    expect(calls).toContain('DELETE /api/me')
    await waitFor(() => expect(r.client.getQueryData(['definitions', 'list'])).toBeUndefined())
  })

  test('別のタブでログインし直して、利用者が A から B に替わったら、前の利用者の定義の問い合わせは、すべて古い扱いになる', async () => {
    let listCalls = 0
    let finish!: (r: Response) => void
    stubApi({
      'GET /api/definitions': () => {
        listCalls++
        if (listCalls === 1) return json({ definitions: [] })
        return new Promise<Response>((res) => (finish = res))
      },
    })
    const r = renderWithProviders(<App />, { route: '/definitions', me: signedIn })
    await screen.findByText('release: r1')
    await waitFor(() => expect(listCalls).toBe(1))
    // 一覧のページが使っている問い合わせと、使われていない問い合わせ
    r.client.setQueryData(['definitions', 'detail', 5], { name: '前の利用者のデータ' })

    const other: Me = { ...signedIn, user: { ...user, id: 2, email: 'other@example.com', name: '別の利用者' } }
    act(() => r.client.setQueryData(['me'], other))

    // 使っている問い合わせは、B として取り直している最中。使われていない問い合わせは捨てた
    await waitFor(() => expect(listCalls).toBe(2))
    const left = r.client.getQueryCache().findAll({ queryKey: ['definitions'] })
    expect(left.length).toBeGreaterThan(0)
    for (const q of left) expect(q.state.isInvalidated).toBe(true)
    expect(r.client.getQueryData(['definitions', 'detail', 5])).toBeUndefined()
    await act(async () => finish(json({ definitions: [] })))
  })

  test('どこかの問い合わせが 401 UNAUTHENTICATED なら、ログインの画面になる', async () => {
    stubApi({ 'GET /api/definitions': () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401) })
    const r = renderWithProviders(<App />, { route: '/definitions', me: signedIn })
    await screen.findByText('release: r1')

    await act(() =>
      r.client
        .fetchQuery({ queryKey: ['definitions'], queryFn: () => apiFetch('/definitions') })
        .catch(() => undefined),
    )

    expect(await screen.findByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
    expect(r.path()).toBe('/definitions')
  })

  test('更新が 401 UNAUTHENTICATED でも、ログインの画面になる', async () => {
    stubApi({ 'POST /api/definitions': () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401) })
    const r = renderWithProviders(<App />, { route: '/definitions', me: signedIn })
    await screen.findByText('release: r1')

    const m = new MutationObserver(r.client, { mutationFn: () => apiFetch('/definitions', { method: 'POST' }) })
    await act(() => m.mutate().catch(() => undefined))

    expect(await screen.findByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
  })

  test('更新がつながらなくても、送り直さない（要求は 1 回だけ）', async () => {
    const calls = stubApi({
      'POST /api/definitions': () => {
        throw new TypeError('network')
      },
    })
    const r = renderWithProviders(<App />, { route: '/definitions', me: signedIn })
    await screen.findByText('release: r1')

    const m = new MutationObserver(r.client, { mutationFn: () => apiFetch('/definitions', { method: 'POST' }) })
    const err = await act(() => m.mutate().catch((e: unknown) => e))

    expect((err as { error: { code: string } }).error.code).toBe('NETWORK')
    expect(calls.filter((c) => c === 'POST /api/definitions')).toHaveLength(1)
  })

  test('/api/me がつながらなければ、1 回だけ取り直し、「サーバにつながりません」と「やり直す」。押すと読み直す', async () => {
    let fail = true
    const calls = stubApi({
      'GET /api/me': () => {
        if (fail) throw new TypeError('network')
        return json(signedIn)
      },
    })
    const r = renderWithProviders(<App />, { route: '/account' })
    expect(await screen.findByText('サーバにつながりません')).toBeInTheDocument()
    expect(calls.filter((c) => c === 'GET /api/me')).toHaveLength(2)

    fail = false
    await r.user.click(screen.getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByText('user@example.com')).toBeInTheDocument()
    await screen.findByText('release: r1')
  })
})
