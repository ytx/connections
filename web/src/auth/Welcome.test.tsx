import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import type { Me } from '../api/session'
import { failure, json, stubApi as stubAll } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import Welcome from './Welcome'

const signedOut: Me = { user: null, accounts_open: true }
const closed: Me = { user: null, accounts_open: false }
const created = { public_id: 'new000000001', has_key: false, is_admin: false }
const restored = { public_id: 'old000000001', has_key: true, is_admin: false }

function renderWelcome(me: Me = signedOut, route = '/definitions/5') {
  const r = renderWithProviders(<Welcome accountsOpen={me.accounts_open} />, { route, me })
  return r
}

// 画面の下の版（/api/health）は、どのテストでも返す。記録からは除く
function stubApi(handlers: Parameters<typeof stubAll>[0]) {
  const calls = stubAll({ 'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }), ...handlers })
  return {
    list: () => calls.filter((c) => c.key !== 'GET /api/health'),
  }
}

const meOf = (r: ReturnType<typeof renderWelcome>) => r.client.getQueryData<Me>(['me'])

describe('Welcome（案内の画面）', () => {
  test('ロゴ、説明、「はじめる」、その下の小さな文、「復元する」、キーを無くすと戻れないこと', () => {
    stubApi({})
    const r = renderWelcome()
    expect(screen.getByRole('heading', { name: 'connections' })).toBeInTheDocument()
    // ロゴは飾り（名前は見出しが持つ）
    expect(r.container.querySelector('img.logo-full')).toHaveAttribute('alt', '')
    expect(screen.getByText(/家電・PC の結線/)).toBeInTheDocument()
    const start = screen.getByRole('button', { name: 'はじめる' })
    const note = screen.getByText(
      'データは、このブラウザに結び付きます。ほかの端末で使うとき、ブラウザのデータを消したときのために、設定から、復元用のキーをダウンロードしておいてください',
    )
    expect(start.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('button', { name: '復元する' })).toBeInTheDocument()
    expect(screen.getByText('復元用のキーを無くし、ブラウザのデータも消すと、データには戻れません')).toBeInTheDocument()
    expect(screen.queryByText('いまは、新しく始められません')).not.toBeInTheDocument()
  })

  test('accounts_open が false なら、「はじめる」を出さず「いまは、新しく始められません」。「復元する」は出す', () => {
    stubApi({})
    renderWelcome(closed)
    expect(screen.queryByRole('button', { name: 'はじめる' })).not.toBeInTheDocument()
    expect(screen.getByText('いまは、新しく始められません')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '復元する' })).toBeInTheDocument()
  })

  test('「はじめる」：POST /api/account。利用者が入り、図のページ（/）へ移る', async () => {
    const calls = stubApi({ 'POST /api/account': () => json({ user: created }, 201) })
    const r = renderWelcome()
    await r.user.click(screen.getByRole('button', { name: 'はじめる' }))
    await waitFor(() => expect(meOf(r)?.user).toEqual(created))
    expect(r.path()).toBe('/')
    expect(calls.list().map((c) => c.key)).toEqual(['POST /api/account'])
  })

  test('「はじめる」：押している間は aria-disabled で、2 度押しても 1 度だけ送る', async () => {
    let finish!: (res: Response) => void
    const calls = stubApi({ 'POST /api/account': () => new Promise<Response>((res) => (finish = res)) })
    const r = renderWelcome()
    const start = screen.getByRole('button', { name: 'はじめる' })
    await r.user.click(start)
    expect(start).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(start)
    await r.user.click(start)
    expect(calls.list()).toHaveLength(1)
    finish(json({ user: created }, 201))
    await waitFor(() => expect(meOf(r)?.user).toEqual(created))
  })

  test.each([
    [403, 'ACCOUNTS_CLOSED', 'いまは、新しく始められません'],
    [403, 'ACCOUNTS_FULL', 'いまは、新しく始められません'],
    [429, 'TOO_MANY_ATTEMPTS', '回数が多すぎます。しばらくしてから、試してください'],
    [503, 'ACCOUNTS_UNAVAILABLE', 'いまは、使えません。しばらくしてから、試してください'],
  ])('「はじめる」の誤り %i %s：文言を出し、利用者は入らない。もう一度押せる', async (status, code, text) => {
    const calls = stubApi({ 'POST /api/account': () => failure(status, code) })
    const r = renderWelcome()
    const start = screen.getByRole('button', { name: 'はじめる' })
    await r.user.click(start)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(meOf(r)?.user).toBeNull()
    expect(r.path()).toBe('/definitions/5')
    expect(start).not.toHaveAttribute('aria-disabled')
    await r.user.click(start)
    expect(calls.list()).toHaveLength(2)
  })

  test('「復元する」を押すと、復元の欄が開く。「やめる」で閉じて、焦点は「復元する」へ', async () => {
    stubApi({})
    const r = renderWelcome()
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    // 開くと、焦点は最初の欄
    expect(screen.getByLabelText('復元用のキーのファイル')).toHaveFocus()
    expect(screen.getByLabelText('復元用のキーを貼る')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.queryByLabelText('復元用のキーを貼る')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '復元する' })).toHaveFocus()
  })

  test('復元すると、その利用者が入り、/ へ移る（前の場所の id の上に着かない）', async () => {
    const calls = stubApi({ 'POST /api/account/restore': () => json({ user: restored }) })
    const r = renderWelcome()
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    await r.user.type(screen.getByLabelText('復元用のキーを貼る'), 'cxk1_abc')
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    await waitFor(() => expect(meOf(r)?.user).toEqual(restored))
    expect(calls.list()).toEqual([{ key: 'POST /api/account/restore', body: { key: 'cxk1_abc' } }])
    expect(r.path()).toBe('/')
  })
})
