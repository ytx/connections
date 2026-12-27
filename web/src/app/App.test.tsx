import { MutationObserver } from '@tanstack/react-query'
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { apiFetch } from '../api/client'
import type { Me } from '../api/session'
import App from '../App'
import { renderWithProviders } from '../test/render'
import { detailOf } from '../test/definitions'

const user = { public_id: 'user00000001', has_key: false, is_admin: false }
const signedIn: Me = { user, accounts_open: true }
const signedOut: Me = { user: null, accounts_open: true }
// 結線図が 1 枚も無い場所（図を描かずに、枠と「まだありません」だけが出る）
const emptyGraph = {
  place: { id: 1, name: '自宅' },
  definitions: [],
  items: [],
  connections: [],
  rooms: [],
  furniture: [],
  diagrams: [],
  diagram_items: [],
}

type Handler = () => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// 「METHOD /api/...」ごとに応答を決めた fetch のにせもの。呼ばれた順に記録する
function stubApi(handlers: Record<string, Handler>) {
  const calls: string[] = []
  const all: Record<string, Handler> = {
    'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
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
  test('鍵が無ければ、深いパスでも案内の画面。パスは変わらない', async () => {
    stubApi({ 'GET /api/me': () => json(signedOut) })
    const r = renderWithProviders(<App />, { route: '/definitions/5' })
    expect(await screen.findByRole('button', { name: 'はじめる' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(r.path()).toBe('/definitions/5')
  })

  test('図のページの ?m=manage は、枠が、結線図の管理のモーダルを開く（配置図のページでは、部屋の管理）', async () => {
    stubApi({
      'GET /api/me': () => json(signedIn),
      'GET /api/places/1/graph': () => json(emptyGraph),
    })
    const r = renderWithProviders(<App />, { route: '/places/1?m=manage' })
    expect(await screen.findByRole('dialog', { name: '結線図を管理' })).toBeInTheDocument()
    expect(await within(screen.getByRole('dialog')).findByText('まだありません')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1')
    r.unmount()
    renderWithProviders(<App />, { route: '/places/1/plan?m=manage' })
    expect(await screen.findByRole('dialog', { name: '部屋を管理' })).toBeInTheDocument()
  })

  test('起動したら「確認中…」。ログインしていれば / は、最後に開いていた図（覚えていなければ、いちばん新しい場所の結線図）へ移る。枠に、ロゴとメニュー', async () => {
    stubApi({
      'GET /api/me': () => json(signedIn),
      'GET /api/places': () => json({ places: [{ id: 1, name: '自宅', item_count: 0, updated_at: '2026-01-01T12:00:00Z' }] }),
      'GET /api/places/1/graph': () => json(emptyGraph),
    })
    const r = renderWithProviders(<App />, { route: '/' })
    expect(screen.getByText('確認中…')).toBeInTheDocument()
    expect(await screen.findByText('まだありません')).toBeInTheDocument()
    expect(r.path()).toBe('/places/1')
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Connections（図へ戻る）' })).toHaveAttribute('href', '/')
    expect(within(banner).getByRole('button', { name: 'メニュー' })).toBeInTheDocument()
    // 版は、画面の下ではなく、メニューの中
    expect(screen.queryByText(/^release:/)).not.toBeInTheDocument()
  })

  test('知らないパスは「ページが見つかりません」と、図へ戻るリンク（/）', async () => {
    stubApi({})
    renderWithProviders(<App />, { route: '/nowhere', me: signedIn })
    expect(await screen.findByRole('heading', { name: 'ページが見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '図へ戻る' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('button', { name: 'メニュー' })).toBeInTheDocument()
  })

  test('/account は設定のモーダル', async () => {
    stubApi({})
    const r = renderWithProviders(<App />, { route: '/account', me: signedIn })
    const dialog = await screen.findByRole('dialog', { name: '設定' })
    expect(within(dialog).getByRole('button', { name: '退会する' })).toBeInTheDocument()
    expect(r.path()).toBe('/?m=settings')
  })

  test('案内の画面で「はじめる」を押すと、利用者が入り、最初の場所の結線図が開く', async () => {
    let me: Me = signedOut
    stubApi({
      'GET /api/me': () => json(me),
      'POST /api/account': () => {
        me = signedIn
        return json({ user }, 201)
      },
      'GET /api/places': () => json({ places: [{ id: 1, name: '自宅', item_count: 0, updated_at: '2026-01-01T12:00:00Z' }] }),
      'GET /api/places/1/graph': () => json(emptyGraph),
    })
    const r = renderWithProviders(<App />, { route: '/definitions/5?m=settings' })
    await r.user.click(await screen.findByRole('button', { name: 'はじめる' }))
    expect(await screen.findByText('まだありません')).toBeInTheDocument()
    expect(r.path()).toBe('/places/1')
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'メニュー' })).toBeInTheDocument()
  })

  test.each(['ACCOUNTS_CLOSED', 'ACCOUNTS_FULL'])('「はじめる」が 403 %s なら、文言を出し、me を取り直す（「はじめる」が消える）', async (code) => {
    let me: Me = signedOut
    const calls = stubApi({
      'GET /api/me': () => json(me),
      'POST /api/account': () => {
        me = { user: null, accounts_open: false }
        return json({ error: { code, message: 'x' } }, 403)
      },
    })
    const r = renderWithProviders(<App />, { route: '/' })
    await r.user.click(await screen.findByRole('button', { name: 'はじめる' }))
    expect(await screen.findByText('いまは、新しく始められません')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'はじめる' })).not.toBeInTheDocument())
    expect(calls.filter((c) => c === 'GET /api/me')).toHaveLength(2)
  })

  test('「はじめる」が 429 なら、me は取り直さない', async () => {
    const calls = stubApi({
      'GET /api/me': () => json(signedOut),
      'POST /api/account': () => json({ error: { code: 'TOO_MANY_ATTEMPTS', message: 'x' } }, 429),
    })
    const r = renderWithProviders(<App />, { route: '/' })
    await r.user.click(await screen.findByRole('button', { name: 'はじめる' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('回数が多すぎます')
    expect(calls.filter((c) => c === 'GET /api/me')).toHaveLength(1)
  })

  test('退会すると、案内の画面になり、ほかの問い合わせは捨てる。URL の ?m= は外す', async () => {
    const calls = stubApi({ 'DELETE /api/account': () => json({ ok: true }) })
    const r = renderWithProviders(<App />, { route: '/account', me: signedIn })
    const dialog = await screen.findByRole('dialog', { name: '設定' })
    r.client.setQueryData(['definitions', 'list'], ['前の利用者のデータ'])

    await r.user.click(within(dialog).getByRole('button', { name: '退会する' }))
    await r.user.click(within(dialog).getByRole('button', { name: '退会を確定する' }))

    expect(await screen.findByRole('button', { name: 'はじめる' })).toBeInTheDocument()
    expect(calls).toContain('DELETE /api/account')
    await waitFor(() => expect(r.client.getQueryData(['definitions', 'list'])).toBeUndefined())
    expect(r.path()).toBe('/')
  })

  test('利用者が A から B に替わったら（復元、別のタブ）、前の利用者の定義の問い合わせは、すべて古い扱いになる。URL の ?m= は外す', async () => {
    let listCalls = 0
    let finish!: (r: Response) => void
    stubApi({
      'GET /api/definitions/5': () => {
        listCalls++
        if (listCalls === 1) return json({ definition: detailOf({ id: 5 }) })
        return new Promise<Response>((res) => (finish = res))
      },
    })
    // 定義の内容のモーダル（?m=def:5）が、定義を問い合わせる
    const r = renderWithProviders(<App />, { route: '/?m=def:5', me: signedIn })
    await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    await waitFor(() => expect(listCalls).toBe(1))
    // モーダルが使っている問い合わせと、使われていない問い合わせ
    r.client.setQueryData(['definitions', 'detail', 6], { name: '前の利用者のデータ' })

    const other: Me = { ...signedIn, user: { ...user, public_id: 'other0000002' } }
    act(() => r.client.setQueryData(['me'], other))
    await waitFor(() => expect(r.path()).toBe('/'))

    // 使っている問い合わせは、B として取り直している最中。使われていない問い合わせは捨てた
    await waitFor(() => expect(listCalls).toBe(2))
    const left = r.client.getQueryCache().findAll({ queryKey: ['definitions'] })
    expect(left.length).toBeGreaterThan(0)
    for (const q of left) expect(q.state.isInvalidated).toBe(true)
    expect(r.client.getQueryData(['definitions', 'detail', 6])).toBeUndefined()
    await act(async () => finish(json({ definition: detailOf({ id: 5 }) })))
  })

  test('利用者が A から B に直接替わったら、深いパスにいても / へ移る（前の利用者の場所の id を使わない）', async () => {
    stubApi({})
    const r = renderWithProviders(<App />, { route: '/nowhere/5?only=usb&m=settings', me: signedIn })
    await screen.findByRole('dialog', { name: '設定' })
    const other: Me = { ...signedIn, user: { ...user, public_id: 'other0000002' } }
    act(() => r.client.setQueryData(['me'], other))
    await waitFor(() => expect(r.path()).toBe('/'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('どこかの問い合わせが 401 UNAUTHENTICATED なら、案内の画面になる', async () => {
    stubApi({ 'GET /api/definitions': () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401) })
    const r = renderWithProviders(<App />, { route: '/', me: signedIn })
    await screen.findByText('場所がありません')

    await act(() =>
      r.client
        .fetchQuery({ queryKey: ['definitions'], queryFn: () => apiFetch('/definitions') })
        .catch(() => undefined),
    )

    expect(await screen.findByRole('button', { name: 'はじめる' })).toBeInTheDocument()
    expect(r.path()).toBe('/')
  })

  test('更新が 401 UNAUTHENTICATED でも、案内の画面になる', async () => {
    stubApi({ 'POST /api/definitions': () => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401) })
    const r = renderWithProviders(<App />, { route: '/', me: signedIn })
    await screen.findByText('場所がありません')

    const m = new MutationObserver(r.client, { mutationFn: () => apiFetch('/definitions', { method: 'POST' }) })
    await act(() => m.mutate().catch(() => undefined))

    expect(await screen.findByRole('button', { name: 'はじめる' })).toBeInTheDocument()
  })

  test('更新がつながらなくても、送り直さない（要求は 1 回だけ）', async () => {
    const calls = stubApi({
      'POST /api/definitions': () => {
        throw new TypeError('network')
      },
    })
    const r = renderWithProviders(<App />, { route: '/', me: signedIn })
    await screen.findByText('場所がありません')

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
    expect(await screen.findByRole('dialog', { name: '設定' })).toBeInTheDocument()
  })
})
