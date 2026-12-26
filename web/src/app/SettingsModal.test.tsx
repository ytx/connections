import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import type { Me } from '../api/session'
import App from '../App'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import SettingsModal from './SettingsModal'

const signedOut: Me = { user: null, google_client_id: '', dev_login: false }
const withPicture: Me = { ...signedIn, user: { ...signedIn.user!, picture_url: 'https://connections.example.com/a.png' } }

function open(me: Me = signedIn) {
  const r = renderWithProviders(<SettingsModal />, { route: '/places/1?only=usb&m=settings', me, root: true })
  return { ...r, dialog: screen.getByRole('dialog', { name: '設定' }) }
}

describe('SettingsModal', () => {
  test('名前とメールアドレス。ログアウトのボタンは無い（アバターのメニューにある）', () => {
    const { dialog } = open()
    expect(within(dialog).getByText('利用者')).toBeInTheDocument()
    expect(within(dialog).getByText('user@example.com')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument()
    expect(document.getElementById('root')).toHaveAttribute('inert')
  })

  test('写真は https:// のときだけ、referrerPolicy="no-referrer" で出す', () => {
    open(withPicture)
    const img = document.querySelector('.modal img')
    expect(img).toHaveAttribute('src', 'https://connections.example.com/a.png')
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer')
  })

  test('写真が読めないとき（onError）は、アバターのメニューと同じく、名前の頭の 1 文字の丸に替える', () => {
    open(withPicture)
    const profile = document.querySelector('.modal .profile')!
    expect(profile.querySelector('.avatar-initial')).toBeNull()
    fireEvent.error(profile.querySelector('img')!)
    expect(profile.querySelector('img')).toBeNull()
    const initial = profile.querySelector('.avatar-initial')
    expect(initial).toHaveTextContent('利')
    expect(initial).toHaveAttribute('aria-hidden', 'true')
  })

  test('写真の URL が https:// でなければ出さない', () => {
    open({ ...signedIn, user: { ...signedIn.user!, picture_url: 'http://connections.example.com/a.png' } })
    expect(document.querySelector('.modal img')).toBeNull()
  })

  test('閉じるボタンで、?m= が外れる（?only= は残る）', async () => {
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '閉じる' }))
    expect(r.path()).toBe('/places/1?only=usb')
  })

  test('退会する → 確かめ（焦点は「やめる」）。Esc は確かめだけを閉じ、モーダルは残る。焦点は「退会する」へ戻る', async () => {
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会する' }))
    expect(within(r.dialog).getByText('退会すると、登録した内容がすべて消えます。元に戻せません')).toBeInTheDocument()
    expect(within(r.dialog).getByRole('button', { name: 'やめる' })).toHaveFocus()
    // 確かめは、モーダルの中（inert の外）にあって押せる
    expect(document.getElementById('root')).not.toContainElement(within(r.dialog).getByRole('button', { name: '退会を確定する' }))

    await r.user.keyboard('{Escape}')
    expect(within(r.dialog).queryByText('退会すると、登録した内容がすべて消えます。元に戻せません')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '設定' })).toBeInTheDocument()
    expect(r.path()).toBe('/places/1?only=usb&m=settings')
    expect(within(r.dialog).getByRole('button', { name: '退会する' })).toHaveFocus()

    // もう 1 度の Esc で、モーダルが閉じる
    await r.user.keyboard('{Escape}')
    expect(r.path()).toBe('/places/1?only=usb')
  })

  test('確かめの「やめる」で、退会しない', async () => {
    const calls = stubApi({})
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会する' }))
    await r.user.click(within(r.dialog).getByRole('button', { name: 'やめる' }))
    expect(within(r.dialog).getByRole('button', { name: '退会する' })).toBeInTheDocument()
    expect(calls).toEqual([])
  })

  test('退会に失敗したら、文を出し、確かめは残る', async () => {
    stubApi({ 'DELETE /api/me': () => failure(500, 'INTERNAL') })
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会する' }))
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会を確定する' }))
    expect(await within(r.dialog).findByRole('alert')).toHaveTextContent('エラーが起きました')
    expect(within(r.dialog).getByRole('button', { name: '退会を確定する' })).not.toHaveAttribute('aria-disabled')
  })

  test('退会の送信中: ボタンは aria-disabled（焦点は残る）。2 度押しても 1 度だけ送る。Esc でも閉じるボタンでも、確かめもモーダルも閉じない。失敗は伝わる', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({ 'DELETE /api/me': () => new Promise<Response>((res) => (finish = res)) })
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会する' }))
    const confirm = within(r.dialog).getByRole('button', { name: '退会を確定する' })
    await r.user.click(confirm)
    await waitFor(() => expect(confirm).toHaveAttribute('aria-disabled', 'true'))
    expect(confirm).toBeEnabled()
    expect(confirm).toHaveFocus()
    expect(within(r.dialog).getByRole('button', { name: 'やめる' })).toHaveAttribute('aria-disabled', 'true')
    const close = within(r.dialog).getByRole('button', { name: '閉じる' })
    expect(close).toHaveAttribute('aria-disabled', 'true')

    await r.user.click(confirm)
    await r.user.keyboard('{Escape}')
    await r.user.click(within(r.dialog).getByRole('button', { name: 'やめる' }))
    await r.user.click(close)
    // 焦点が外（body）に落ちていても、閉じない
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(r.path()).toBe('/places/1?only=usb&m=settings')
    expect(within(r.dialog).getByText('退会すると、登録した内容がすべて消えます。元に戻せません')).toBeInTheDocument()
    expect(calls.filter((c) => c.key === 'DELETE /api/me')).toHaveLength(1)

    finish(failure(500, 'INTERNAL'))
    expect(await within(r.dialog).findByRole('alert')).toHaveTextContent('エラーが起きました')
    expect(confirm).not.toHaveAttribute('aria-disabled')
    expect(close).not.toHaveAttribute('aria-disabled')
  })
})

describe('?m=settings（アプリの中）', () => {
  test('枠の上に設定のモーダルが開く。退会すると、ログインの画面になり、ほかの問い合わせは捨てる', async () => {
    const calls = stubApi({
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'GET /api/places': () => json({ places: [] }),
      'DELETE /api/me': () => json({ ok: true }),
    })
    const r = renderWithProviders(<App />, { route: '/?m=settings', me: signedIn, root: true })
    const dialog = await screen.findByRole('dialog', { name: '設定' })
    expect(document.getElementById('root')).toHaveAttribute('inert')
    // 後ろは枠（場所が 0 件のときの Landing）
    await screen.findByText('場所がありません')
    r.client.setQueryData(['definitions', 'list'], ['前の利用者のデータ'])

    await r.user.click(within(dialog).getByRole('button', { name: '退会する' }))
    await r.user.click(within(dialog).getByRole('button', { name: '退会を確定する' }))

    expect(await screen.findByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
    expect(calls.map((c) => c.key)).toContain('DELETE /api/me')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.getElementById('root')).not.toHaveAttribute('inert')
    // ?m= は外れる（ログインし直したとき、設定がいきなり開かない）
    await waitFor(() => expect(r.path()).toBe('/'))
    await waitFor(() => expect(r.client.getQueryData(['definitions', 'list'])).toBeUndefined())
    expect(r.client.getQueryData(['me'])).toEqual(signedOut)
  })

  test('知らない ?m= では、何も開かず、?m= が外れる', async () => {
    stubApi({
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'GET /api/places': () => json({ places: [] }),
    })
    const r = renderWithProviders(<App />, { route: '/?m=nothing', me: signedIn, root: true })
    await screen.findByText('場所がありません')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(r.path()).toBe('/')
    expect(document.getElementById('root')).not.toHaveAttribute('inert')
  })
})
