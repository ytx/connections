import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Me } from '../api/session'
import App from '../App'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import SettingsModal from './SettingsModal'
import { useModal } from './useModal'

const signedOut: Me = { user: null, accounts_open: true }
const withKey: Me = { ...signedIn, user: { ...signedIn.user!, has_key: true } }
const LEAVE_TEXT = 'サーバのデータを、すべて消します。ほかの端末からも見えなくなり、復元用のキーを持っていても、元に戻せません'
const AGAIN_TEXT = 'ダウンロードが始まらなかったときは、もう一度、ダウンロードしてください（前のキーは、もう使えません）'
const REPLACE_TEXT = '新しいキーを作ります。前にダウンロードしたキーは、使えなくなります'
const NO_RETURN_TEXT = 'いまのデータには、戻れなくなります'
const SWITCH_TEXT = 'この端末は、復元したデータに切り替わります'
// テストの中だけで使う、にせのキー
const KEY = 'cxk1_testonlyvalue0123456789abcdefghijklmnopq'

function open(me: Me = signedIn) {
  const r = renderWithProviders(<SettingsModal />, { route: '/places/1?only=usb&m=settings', me, root: true })
  return { ...r, dialog: screen.getByRole('dialog', { name: '設定' }) }
}

// OS の配色を差し替える（jsdom には matchMedia が無い）
function stubOsTheme(dark: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' ? dark : false, media: q }))
}

// Blob の URL の関数を差し替える。afterEach で元に戻す
const originalBlobUrls = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
}
function stubBlobUrls(create: (b: Blob) => string, revoke: (url: string) => void) {
  Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true, writable: true })
  Object.defineProperty(URL, 'revokeObjectURL', { value: revoke, configurable: true, writable: true })
}

// ダウンロード（Blob の URL と、download の付いたリンクの click）を見張る
function watchDownload() {
  const blobs: Blob[] = []
  const clicks: { href: string; download: string; inDom: boolean }[] = []
  const create = vi.fn((b: Blob) => {
    blobs.push(b)
    return `blob:test/${blobs.length}`
  })
  const revoke = vi.fn()
  stubBlobUrls(create, revoke)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ href: this.href, download: this.download, inDom: document.contains(this) })
  })
  return { blobs, clicks, create, revoke, click }
}

// Blob の中身（jsdom の Blob は text() を持たないことがあるので、FileReader で読む）
const textOf = (b: Blob) =>
  new Promise<string>((res) => {
    const reader = new FileReader()
    reader.onload = () => res(String(reader.result))
    reader.readAsText(b)
  })

describe('SettingsModal', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    stubOsTheme(false)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    for (const [name, d] of Object.entries(originalBlobUrls)) {
      if (d) Object.defineProperty(URL, name, d)
      else delete (URL as unknown as Record<string, unknown>)[name]
    }
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  test('並び：配色、復元用のキー、利用者の番号、退会。名前、メールアドレス、写真、ログアウト、「アカウント」の言葉は無い', () => {
    const { dialog } = open()
    const names = within(dialog)
      .getAllByRole('region')
      .map((el) => el.getAttribute('aria-labelledby'))
      .map((id) => document.getElementById(id!)!.textContent)
    expect(names).toEqual(['配色', '復元用のキー', '利用者の番号', '退会'])
    expect(within(dialog).getByRole('button', { name: '退会する' })).toBeInTheDocument()
    expect(within(dialog).queryByText('user@example.com')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'ログアウト' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument()
    expect(dialog.textContent).not.toContain('アカウント')
    expect(document.getElementById('root')).toHaveAttribute('inert')
  })

  test('退会の説明は、消える範囲（サーバのデータ、ほかの端末）を書く', () => {
    const { dialog } = open()
    const region = within(dialog).getByRole('region', { name: '退会' })
    expect(within(region).getByText('あなたのデータ（場所、定義、復元用のキー）を、サーバから、すべて消します。同じデータを使っている、ほかの端末からも消えます')).toBeInTheDocument()
  })

  test('利用者の番号は、読むだけ。説明つき', () => {
    const { dialog } = open()
    const region = within(dialog).getByRole('region', { name: '利用者の番号' })
    expect(within(region).getByText('user00000001')).toBeInTheDocument()
    expect(within(region).getByText('管理者を決めるときに使う番号です。秘密ではありません')).toBeInTheDocument()
    expect(within(region).queryByRole('textbox')).not.toBeInTheDocument()
  })

  describe('配色', () => {
    test('覚えた配色が無ければ、「OS に合わせる」は入っている。外すと、いま見えている配色を cx.theme に書く（見た目は変わらない）', async () => {
      stubOsTheme(true)
      const r = open()
      const box = within(r.dialog).getByRole('checkbox', { name: 'OS に合わせる' })
      expect(box).toBeChecked()
      await r.user.click(box)
      expect(box).not.toBeChecked()
      expect(localStorage.getItem('cx.theme')).toBe('dark')
      expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    })

    test('ボタンで選んだ配色があれば、外れて見える。入れると、cx.theme を消し、<html data-theme> を外す', async () => {
      localStorage.setItem('cx.theme', 'light')
      document.documentElement.setAttribute('data-theme', 'light')
      const r = open()
      const box = within(r.dialog).getByRole('checkbox', { name: 'OS に合わせる' })
      expect(box).not.toBeChecked()
      await r.user.click(box)
      expect(box).toBeChecked()
      expect(localStorage.getItem('cx.theme')).toBeNull()
      expect(document.documentElement).not.toHaveAttribute('data-theme')
    })
  })

  describe('復元用のキーのダウンロード', () => {
    test('キーがまだ無ければ、確かめずに作り、connections-key.txt（キーの 1 行と改行）を保存させる。URL は捨てる。me を取り直す', async () => {
      const dl = watchDownload()
      const calls = stubApi({
        'POST /api/account/key': () => json({ key: KEY }),
        'GET /api/me': () => json(withKey),
      })
      const r = open()
      await r.user.click(within(r.dialog).getByRole('button', { name: '復元用のキーをダウンロード' }))
      await waitFor(() => expect(dl.clicks).toHaveLength(1))
      expect(within(r.dialog).queryByText(REPLACE_TEXT)).not.toBeInTheDocument()
      expect(dl.clicks[0]).toEqual({ href: 'blob:test/1', download: 'connections-key.txt', inDom: false })
      expect(await textOf(dl.blobs[0])).toBe(`${KEY}\n`)
      expect(dl.blobs[0].type).toBe('text/plain')
      await waitFor(() => expect(dl.revoke).toHaveBeenCalledWith('blob:test/1'), { timeout: 3000 })
      // 保存を始めた後は、始まらなかったときの文（前もって置いた role="status" の中。読み上げに届く）
      expect(await within(r.dialog).findByText(AGAIN_TEXT)).toBeInTheDocument()
      expect(within(r.dialog).getByRole('status')).toHaveTextContent(AGAIN_TEXT)
      // me を取り直して、has_key が true に
      await waitFor(() => expect(r.client.getQueryData<Me>(['me'])?.user?.has_key).toBe(true))
      expect(calls.map((c) => c.key)).toEqual(['POST /api/account/key', 'GET /api/me'])
      // キーは、画面にも、問い合わせの覚えにも残らない
      expect(document.body.innerHTML).not.toContain(KEY)
      expect(document.querySelector('a[download]')).toBeNull()
      expect(JSON.stringify(r.client.getMutationCache().getAll().map((m) => m.state))).not.toContain(KEY)
      expect(JSON.stringify(r.client.getQueryCache().getAll().map((q) => q.state))).not.toContain(KEY)
    })

    test('キーがあれば、確かめる。「やめる」なら作らない。焦点は戻る', async () => {
      const calls = stubApi({})
      const r = open(withKey)
      const button = within(r.dialog).getByRole('button', { name: '復元用のキーをダウンロード' })
      await r.user.click(button)
      const region = within(r.dialog).getByRole('region', { name: '復元用のキー' })
      expect(within(region).getByText(REPLACE_TEXT)).toBeInTheDocument()
      expect(within(region).getByRole('button', { name: 'やめる' })).toHaveFocus()
      await r.user.click(within(region).getByRole('button', { name: 'やめる' }))
      expect(within(region).queryByText(REPLACE_TEXT)).not.toBeInTheDocument()
      expect(within(region).getByRole('button', { name: '復元用のキーをダウンロード' })).toHaveFocus()
      expect(calls).toEqual([])
    })

    test('キーがあれば、確かめて「新しいキーを作る」で作り、保存させる', async () => {
      const dl = watchDownload()
      stubApi({ 'POST /api/account/key': () => json({ key: KEY }), 'GET /api/me': () => json(withKey) })
      const r = open(withKey)
      await r.user.click(within(r.dialog).getByRole('button', { name: '復元用のキーをダウンロード' }))
      await r.user.click(within(r.dialog).getByRole('button', { name: '新しいキーを作る' }))
      await waitFor(() => expect(dl.clicks).toHaveLength(1))
      expect(await textOf(dl.blobs[0])).toBe(`${KEY}\n`)
      expect(await within(r.dialog).findByText(AGAIN_TEXT)).toBeInTheDocument()
      expect(within(r.dialog).queryByText(REPLACE_TEXT)).not.toBeInTheDocument()
    })

    test.each([
      [429, 'TOO_MANY_ATTEMPTS', '回数が多すぎます。しばらくしてから、試してください'],
      [503, 'ACCOUNTS_UNAVAILABLE', 'いまは、使えません。しばらくしてから、試してください'],
      [500, 'INTERNAL', 'エラーが起きました'],
    ])('作れなかった（%i）：文を出し、保存しない。「始まらなかったときは」の文は出さない', async (status, code, text) => {
      const dl = watchDownload()
      const calls = stubApi({ 'POST /api/account/key': () => failure(status, code) })
      const r = open()
      await r.user.click(within(r.dialog).getByRole('button', { name: '復元用のキーをダウンロード' }))
      expect(await within(r.dialog).findByRole('alert')).toHaveTextContent(text)
      expect(dl.create).not.toHaveBeenCalled()
      expect(within(r.dialog).queryByText(AGAIN_TEXT)).not.toBeInTheDocument()
      expect(calls.map((c) => c.key)).toEqual(['POST /api/account/key'])
    })

    test('作った後に、保存に失敗した：文を出し、「始まらなかったときは」の文も出す。me は取り直す', async () => {
      stubBlobUrls(() => {
        throw new Error('denied')
      }, vi.fn())
      const calls = stubApi({ 'POST /api/account/key': () => json({ key: KEY }), 'GET /api/me': () => json(withKey) })
      const r = open()
      await r.user.click(within(r.dialog).getByRole('button', { name: '復元用のキーをダウンロード' }))
      expect(await within(r.dialog).findByRole('alert')).toHaveTextContent('エラーが起きました')
      expect(within(r.dialog).getByText(AGAIN_TEXT)).toBeInTheDocument()
      await waitFor(() => expect(calls.map((c) => c.key)).toContain('GET /api/me'))
      expect(document.body.innerHTML).not.toContain(KEY)
    })

    test('作っている間は、ボタンは aria-disabled。2 度押しても 1 度だけ。閉じるボタンも押せない', async () => {
      watchDownload()
      let finish!: (r: Response) => void
      const calls = stubApi({
        'POST /api/account/key': () => new Promise<Response>((res) => (finish = res)),
        'GET /api/me': () => json(withKey),
      })
      const r = open()
      // 知らせの入れ物（role="status"）は、前もって置いてある（空）
      expect(within(r.dialog).getByRole('status')).toHaveTextContent('')
      const button = within(r.dialog).getByRole('button', { name: '復元用のキーをダウンロード' })
      await r.user.click(button)
      await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
      await r.user.click(button)
      expect(within(r.dialog).getByRole('button', { name: '閉じる' })).toHaveAttribute('aria-disabled', 'true')
      expect(calls.filter((c) => c.key === 'POST /api/account/key')).toHaveLength(1)
      finish(json({ key: KEY }))
      await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
    })
  })

  describe('復元する', () => {
    test('いまの利用者にキーが無ければ、「いまのデータには、戻れなくなります」と確かめる。「やめる」で戻る', async () => {
      stubApi({})
      const r = open()
      const region = within(r.dialog).getByRole('region', { name: '復元用のキー' })
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      expect(within(region).getByText(NO_RETURN_TEXT)).toBeInTheDocument()
      expect(within(region).queryByLabelText('復元用のキーを貼る')).not.toBeInTheDocument()
      expect(within(region).getByRole('button', { name: 'やめる' })).toHaveFocus()
      await r.user.click(within(region).getByRole('button', { name: 'やめる' }))
      expect(within(region).queryByText(NO_RETURN_TEXT)).not.toBeInTheDocument()
      expect(within(region).getByRole('button', { name: '復元する' })).toHaveFocus()
    })

    test('確かめて「復元に進む」と、案内の画面と同じ欄。切り替わることを 1 文で知らせる', async () => {
      stubApi({})
      const r = open()
      const region = within(r.dialog).getByRole('region', { name: '復元用のキー' })
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      await r.user.click(within(region).getByRole('button', { name: '復元に進む' }))
      expect(within(region).getByText(SWITCH_TEXT)).toBeInTheDocument()
      expect(within(region).getByLabelText('復元用のキーのファイル')).toHaveFocus()
      expect(within(region).getByLabelText('復元用のキーを貼る')).toBeInTheDocument()
    })

    test('キーがあれば、確かめずに欄を開き、切り替わることを 1 文で知らせる。「やめる」で閉じる', async () => {
      stubApi({})
      const r = open(withKey)
      const region = within(r.dialog).getByRole('region', { name: '復元用のキー' })
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      expect(within(region).queryByText(NO_RETURN_TEXT)).not.toBeInTheDocument()
      expect(within(region).getByText(SWITCH_TEXT)).toBeInTheDocument()
      await r.user.click(within(region).getByRole('button', { name: 'やめる' }))
      expect(within(region).queryByLabelText('復元用のキーを貼る')).not.toBeInTheDocument()
      expect(within(region).getByRole('button', { name: '復元する' })).toHaveFocus()
    })

    test('自分のキーで復元した（同じ利用者）：モーダルを閉じるだけ。パスはそのまま', async () => {
      stubApi({ 'POST /api/account/restore': () => json({ user: withKey.user }) })
      const r = open(withKey)
      const region = within(r.dialog).getByRole('region', { name: '復元用のキー' })
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      await r.user.type(within(region).getByLabelText('復元用のキーを貼る'), KEY)
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      await waitFor(() => expect(r.path()).toBe('/places/1?only=usb'))
    })

    test('自分のキーの復元を送っている間に、設定が閉じられた（ブラウザの「戻る」など）：通っても、もう閉じない（もう 1 つ戻らない）', async () => {
      let finish!: (r: Response) => void
      stubApi({ 'POST /api/account/restore': () => new Promise<Response>((res) => (finish = res)) })
      let go!: (to: string) => void
      // ?m=settings のときだけ、設定を描く（AppShell の Modals と同じ）
      function Host() {
        const { current } = useModal()
        const navigate = useNavigate()
        go = (to) => void navigate(to)
        return current?.kind === 'settings' ? <SettingsModal /> : null
      }
      const r = renderWithProviders(<Host />, { route: '/places/1?only=usb&m=settings', me: withKey, root: true })
      const region = within(screen.getByRole('dialog', { name: '設定' })).getByRole('region', { name: '復元用のキー' })
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      await r.user.type(within(region).getByLabelText('復元用のキーを貼る'), KEY)
      await r.user.click(within(region).getByRole('button', { name: '復元する' }))
      act(() => go('/places/2'))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      await act(async () => finish(json({ user: withKey.user })))
      await waitFor(() => expect(r.client.getMutationCache().getAll().every((m) => m.state.status !== 'pending')).toBe(true))
      expect(r.path()).toBe('/places/2')
    })

    test('キーを無くしたときのことを書く', () => {
      const { dialog } = open()
      expect(within(dialog).getByText('復元用のキーを無くし、ブラウザのデータも消すと、データには戻れません')).toBeInTheDocument()
    })

    const SITE_DATA_TEXT = 'この端末には、通信がないときのために、最後に見た内容が残ります。共有の機械では、使い終わったら、ブラウザの設定で、このサイトのデータを消してください（鍵と、残した内容が消えます。サーバのデータは残ります）'
    const CAN_RESTORE_TEXT = '消した後は、復元用のキーで戻せます'
    const MAKE_KEY_FIRST_TEXT = '消す前に、復元用のキーを作ってください。キーが無いと、サーバのデータへ戻れません'

    test('キーを作ってある人：最後に見た内容が残ること、共有の機械ではブラウザでこのサイトのデータを消すこと、消した後はキーで戻せることを書く', () => {
      const { dialog } = open(withKey)
      const region = within(dialog).getByRole('region', { name: '復元用のキー' })
      expect(within(region).getByText(SITE_DATA_TEXT)).toBeInTheDocument()
      expect(within(region).getByText(CAN_RESTORE_TEXT)).toBeInTheDocument()
      expect(within(region).queryByText(MAKE_KEY_FIRST_TEXT)).not.toBeInTheDocument()
    })

    test('キーを作っていない人：戻せるとは書かず、消す前にキーを作るよう、目立つ形（色だけに頼らない）で書く', () => {
      const { dialog } = open(signedIn)
      const region = within(dialog).getByRole('region', { name: '復元用のキー' })
      expect(within(region).getByText(SITE_DATA_TEXT)).toBeInTheDocument()
      expect(within(region).queryByText(CAN_RESTORE_TEXT)).not.toBeInTheDocument()
      const warning = within(region).getByText(MAKE_KEY_FIRST_TEXT)
      // 枠で囲み、太字にする（色だけで伝えない）
      expect(warning.tagName).toBe('STRONG')
      expect(warning.closest('p')).toHaveClass('notice')
    })
  })

  test('閉じるボタンで、?m= が外れる（?only= は残る）', async () => {
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '閉じる' }))
    expect(r.path()).toBe('/places/1?only=usb')
  })

  test('退会する → 確かめ（焦点は「やめる」）。Esc は確かめだけを閉じ、モーダルは残る。焦点は「退会する」へ戻る', async () => {
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会する' }))
    expect(within(r.dialog).getByText(LEAVE_TEXT)).toBeInTheDocument()
    expect(within(r.dialog).getByRole('button', { name: 'やめる' })).toHaveFocus()
    // 確かめは、モーダルの中（inert の外）にあって押せる
    expect(document.getElementById('root')).not.toContainElement(within(r.dialog).getByRole('button', { name: '退会を確定する' }))

    await r.user.keyboard('{Escape}')
    expect(within(r.dialog).queryByText(LEAVE_TEXT)).not.toBeInTheDocument()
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
    stubApi({ 'DELETE /api/account': () => failure(500, 'INTERNAL') })
    const r = open()
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会する' }))
    await r.user.click(within(r.dialog).getByRole('button', { name: '退会を確定する' }))
    expect(await within(r.dialog).findByRole('alert')).toHaveTextContent('エラーが起きました')
    expect(within(r.dialog).getByRole('button', { name: '退会を確定する' })).not.toHaveAttribute('aria-disabled')
  })

  test('退会の送信中: ボタンは aria-disabled（焦点は残る）。2 度押しても 1 度だけ送る。Esc でも閉じるボタンでも、確かめもモーダルも閉じない。失敗は伝わる', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({ 'DELETE /api/account': () => new Promise<Response>((res) => (finish = res)) })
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
    expect(within(r.dialog).getByText(LEAVE_TEXT)).toBeInTheDocument()
    expect(calls.filter((c) => c.key === 'DELETE /api/account')).toHaveLength(1)

    finish(failure(500, 'INTERNAL'))
    expect(await within(r.dialog).findByRole('alert')).toHaveTextContent('エラーが起きました')
    expect(confirm).not.toHaveAttribute('aria-disabled')
    expect(close).not.toHaveAttribute('aria-disabled')
  })
})

describe('?m=settings（アプリの中）', () => {
  test('枠の上に設定のモーダルが開く。退会すると、案内の画面になり、ほかの問い合わせは捨てる', async () => {
    const calls = stubApi({
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'GET /api/places': () => json({ places: [] }),
      'DELETE /api/account': () => json({ ok: true }),
    })
    const r = renderWithProviders(<App />, { route: '/?m=settings', me: signedIn, root: true })
    const dialog = await screen.findByRole('dialog', { name: '設定' })
    expect(document.getElementById('root')).toHaveAttribute('inert')
    // 後ろは枠（場所が 0 件のときの Landing）
    await screen.findByText('場所がありません')
    r.client.setQueryData(['definitions', 'list'], ['前の利用者のデータ'])

    await r.user.click(within(dialog).getByRole('button', { name: '退会する' }))
    await r.user.click(within(dialog).getByRole('button', { name: '退会を確定する' }))

    expect(await screen.findByRole('button', { name: 'はじめる' })).toBeInTheDocument()
    expect(calls.map((c) => c.key)).toContain('DELETE /api/account')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.getElementById('root')).not.toHaveAttribute('inert')
    // ?m= は外れる（次の利用者で、設定がいきなり開かない）
    await waitFor(() => expect(r.path()).toBe('/'))
    await waitFor(() => expect(r.client.getQueryData(['definitions', 'list'])).toBeUndefined())
    expect(r.client.getQueryData(['me'])).toEqual(signedOut)
  })

  test('設定から復元すると、別の利用者に替わる：前の利用者の問い合わせは捨て、場所の一覧は替わった後に読み直す。/ へ移り、モーダルは閉じる', async () => {
    const restored = { public_id: 'other0000001', has_key: true, is_admin: false }
    let switched = false
    const calls = stubApi({
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'GET /api/places': () => json({ places: [] }),
      'POST /api/account/restore': () => {
        switched = true
        return json({ user: restored })
      },
    })
    // 前の利用者が最後に開いた図（替わった先の一覧には無い）
    localStorage.setItem('cx.last', JSON.stringify({ place: 1, view: 'diagram', id: 2 }))
    const r = renderWithProviders(<App />, { route: '/?m=settings', me: withKey, root: true })
    const dialog = await screen.findByRole('dialog', { name: '設定' })
    await screen.findByText('場所がありません')
    // 前の利用者の、いま使っていない問い合わせ（一覧など）
    r.client.setQueryData(['definitions', 'list'], ['前の利用者のデータ'])
    const before = r.client.getQueryState(['places', 'list'])!.dataUpdatedAt

    const region = within(dialog).getByRole('region', { name: '復元用のキー' })
    await r.user.click(within(region).getByRole('button', { name: '復元する' }))
    await r.user.type(within(region).getByLabelText('復元用のキーを貼る'), KEY)
    await r.user.click(within(region).getByRole('button', { name: '復元する' }))

    await waitFor(() => expect(r.client.getQueryData<Me>(['me'])?.user).toEqual(restored))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(r.path()).toBe('/'))
    await waitFor(() => expect(r.client.getQueryData(['definitions', 'list'])).toBeUndefined())
    // 場所の一覧は、替わった後に読み直した
    await waitFor(() => {
      const keys = calls.map((c) => c.key)
      expect(keys.lastIndexOf('GET /api/places')).toBeGreaterThan(keys.indexOf('POST /api/account/restore'))
    })
    await waitFor(() => expect(r.client.getQueryState(['places', 'list'])!.dataUpdatedAt).toBeGreaterThan(before))
    expect(switched).toBe(true)
    // 前の利用者の図へは送らない
    expect(await screen.findByText('場所がありません')).toBeInTheDocument()
    expect(r.path()).toBe('/')
    expect(document.body.innerHTML).not.toContain(KEY)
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
