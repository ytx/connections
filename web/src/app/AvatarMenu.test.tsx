import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Me } from '../api/session'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import AvatarMenu from './AvatarMenu'

const withUser = (over: Partial<NonNullable<Me['user']>>): Me => ({ ...signedIn, user: { ...signedIn.user!, ...over } })

function renderMenu({ me = signedIn, release = 'abcdef0123456789', route = '/places/1/diagrams/2?only=usb' } = {}) {
  const calls = stubApi({
    'GET /api/health': () => json({ ok: true, db: true, release }),
    'POST /api/auth/logout': () => json({ ok: true }),
  })
  const r = renderWithProviders(
    <>
      <AvatarMenu />
      <button type="button">外のボタン</button>
    </>,
    { route, me },
  )
  return { ...r, calls, button: screen.getByRole('button', { name: 'アカウントのメニュー' }) }
}

// メニューの中の、項目と区切り線の並び（役割と名前）
function rolesOf(menu: HTMLElement): string[] {
  const out: string[] = []
  for (const el of menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="separator"], [role="group"]')) {
    const role = el.getAttribute('role')!
    if (role === 'separator') out.push('---')
    else if (role === 'group') out.push(`group:${el.getAttribute('aria-label')}`)
    // 項目は、支援技術に読まれる名前で（「準備中」は説明なので、名前に入らない）
    else {
      const by = el.getAttribute('aria-labelledby')
      out.push((by ? document.getElementById(by)! : el).textContent!.trim())
    }
  }
  return out
}

describe('AvatarMenu', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })
  afterEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  test('ボタン：名前は「アカウントのメニュー」。aria-haspopup="menu"、aria-expanded。開くと role="menu"', async () => {
    const r = renderMenu()
    expect(r.button).toHaveAttribute('aria-haspopup', 'menu')
    expect(r.button).toHaveAttribute('aria-expanded', 'false')
    expect(r.button).toHaveAttribute('title', 'アカウントのメニュー')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await r.user.click(r.button)
    expect(r.button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu', { name: 'アカウントのメニュー' })).toBeInTheDocument()
  })

  test('項目の並びと、区切り線の位置。アカウント名とバージョンは、項目でない文', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    const menu = screen.getByRole('menu')
    expect(rolesOf(menu)).toEqual([
      '日本語 / English',
      'group:配色',
      '端末に合わせる',
      'ライト',
      'ダーク',
      '---',
      '設定',
      '---',
      'マニュアル',
      'リリースノート',
      '---',
      'ログアウト',
    ])
    // アカウント名とバージョン：項目の前に、文として出す（メニューの説明）
    const head = document.getElementById(menu.getAttribute('aria-describedby')!)!
    expect(head).toHaveTextContent('利用者')
    expect(await within(head).findByText('v abcdef0')).toBeInTheDocument()
    expect(head.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(menu).queryByText('利用者')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('menuitem', { name: /利用者|v abcdef0/ })).toHaveLength(0)
  })

  test('名前が空なら、アカウント名にメールアドレス', async () => {
    const r = renderMenu({ me: withUser({ name: '' }) })
    await r.user.click(r.button)
    const head = document.getElementById(screen.getByRole('menu').getAttribute('aria-describedby')!)!
    expect(head).toHaveTextContent('user@example.com')
  })

  test('バージョン：release が dev のときは「v dev」', async () => {
    const r = renderMenu({ release: 'dev' })
    await r.user.click(r.button)
    expect(await screen.findByText('v dev')).toBeInTheDocument()
  })

  test('押せない 3 つ（日本語 / English、マニュアル、リリースノート）：aria-disabled と、説明「準備中」。押しても、Enter・Space でも、何も起きず、閉じない', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    for (const name of ['日本語 / English', 'マニュアル', 'リリースノート']) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toHaveAttribute('aria-disabled', 'true')
      expect(item).toHaveAttribute('title', '準備中')
      expect(item).toHaveAccessibleDescription('準備中')
      // 「準備中」は、項目の中に見える文字で出す（名前には混ざらない）
      expect(within(item).getByText('準備中')).toBeVisible()
      expect(item).toHaveAccessibleName(name)
      await r.user.click(item)
      expect(screen.getByRole('menu')).toBeInTheDocument()
      item.focus()
      await r.user.keyboard('{Enter}')
      await r.user.keyboard(' ')
      expect(screen.getByRole('menu')).toBeInTheDocument()
      expect(r.path()).toBe('/places/1/diagrams/2?only=usb')
    }
    // 押せる項目には、aria-disabled が無い
    expect(screen.getByRole('menuitem', { name: '設定' })).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('menuitem', { name: 'ログアウト' })).not.toHaveAttribute('aria-disabled')
  })

  test('開くと、最初の項目へ焦点。矢印のキーで、押せない項目も含めて移る（端では反対の端へ）。Home・End', async () => {
    const r = renderMenu()
    r.button.focus()
    await r.user.keyboard('{Enter}')
    expect(screen.getByRole('menuitem', { name: '日本語 / English' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitemradio', { name: '端末に合わせる' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: 'ログアウト' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: 'リリースノート' })).toHaveFocus()
    await r.user.keyboard('{Home}')
    expect(screen.getByRole('menuitem', { name: '日本語 / English' })).toHaveFocus()
    await r.user.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'ログアウト' })).toHaveFocus()
  })

  test('Tab を押すと、メニューの外へ出て閉じる。その後の Esc でも落ちない', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    expect(screen.getByRole('menuitem', { name: '日本語 / English' })).toHaveFocus()
    await r.user.keyboard('{Tab}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '外のボタン' })).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(r.button).toHaveAttribute('aria-expanded', 'false')
  })

  test('Esc で閉じて、ボタンへ焦点。外を押しても閉じる', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    await r.user.keyboard('{ArrowDown}')
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(r.button).toHaveFocus()
    await r.user.click(r.button)
    await r.user.click(screen.getByRole('button', { name: '外のボタン' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  test('配色：いまの配色に aria-checked。選ぶと data-theme が変わり、覚える。メニューは閉じない', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    const radios = () => screen.getAllByRole('menuitemradio').map((el) => [el.textContent, el.getAttribute('aria-checked')])
    expect(radios()).toEqual([
      ['端末に合わせる', 'true'],
      ['ライト', 'false'],
      ['ダーク', 'false'],
    ])
    await r.user.click(screen.getByRole('menuitemradio', { name: 'ダーク' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(localStorage.getItem('cx.theme')).toBe('dark')
    expect(radios()).toEqual([
      ['端末に合わせる', 'false'],
      ['ライト', 'false'],
      ['ダーク', 'true'],
    ])
    expect(screen.getByRole('menu')).toBeInTheDocument()
    // キーボード（Space）でも選べる
    screen.getByRole('menuitemradio', { name: 'ライト' }).focus()
    await r.user.keyboard(' ')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    screen.getByRole('menuitemradio', { name: '端末に合わせる' }).focus()
    await r.user.keyboard('{Enter}')
    expect(document.documentElement).not.toHaveAttribute('data-theme')
    expect(localStorage.getItem('cx.theme')).toBeNull()
    expect(screen.getByRole('menu')).toBeInTheDocument()
  })

  test('「設定」：メニューを閉じて、設定のモーダルを開く（?m=settings。?only= は残る）。焦点はボタンへ', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    await r.user.click(screen.getByRole('menuitem', { name: '設定' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/2?only=usb&m=settings')
    expect(r.button).toHaveFocus()
  })

  test('「ログアウト」：ログアウトの API を呼び、ログインしていない状態になる', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    await r.user.click(screen.getByRole('menuitem', { name: 'ログアウト' }))
    await waitFor(() => expect(r.calls.map((c) => c.key)).toContain('POST /api/auth/logout'))
    await waitFor(() => expect(r.client.getQueryData<Me>(['me'])?.user).toBeNull())
  })

  test('「ログアウト」の失敗：メニューに誤りの文。送信中は aria-disabled で、2 度押しても 1 度だけ送る', async () => {
    let finish!: (res: Response) => void
    const calls = stubApi({
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'POST /api/auth/logout': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = renderWithProviders(<AvatarMenu />, { route: '/places/1', me: signedIn })
    await r.user.click(screen.getByRole('button', { name: 'アカウントのメニュー' }))
    const logout = screen.getByRole('menuitem', { name: 'ログアウト' })
    await r.user.click(logout)
    expect(logout).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(logout)
    expect(calls.filter((c) => c.key === 'POST /api/auth/logout')).toHaveLength(1)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    finish(failure(500, 'INTERNAL'))
    expect(await screen.findByRole('alert')).toHaveTextContent('エラーが起きました')
    expect(logout).not.toHaveAttribute('aria-disabled')
    expect(r.client.getQueryData<Me>(['me'])?.user).not.toBeNull()
  })

  describe('写真', () => {
    test('https:// のときは img（referrerPolicy="no-referrer"、alt=""）', () => {
      const r = renderMenu({ me: withUser({ picture_url: 'https://example.com/p.png' }) })
      const img = r.button.querySelector('img')!
      expect(img).toHaveAttribute('src', 'https://example.com/p.png')
      expect(img).toHaveAttribute('referrerpolicy', 'no-referrer')
      expect(img).toHaveAttribute('alt', '')
      expect(r.button).not.toHaveTextContent('利')
    })

    test('読めないとき（onError）は、名前の頭の 1 文字', () => {
      const r = renderMenu({ me: withUser({ picture_url: 'https://example.com/p.png' }) })
      fireEvent.error(r.button.querySelector('img')!)
      expect(r.button.querySelector('img')).toBeNull()
      expect(r.button).toHaveTextContent('利')
    })

    test('http:// は出さない（頭の 1 文字）', () => {
      const r = renderMenu({ me: withUser({ picture_url: 'http://example.com/p.png' }) })
      expect(r.button.querySelector('img')).toBeNull()
      expect(r.button).toHaveTextContent('利')
    })

    test('写真が無く、名前も空なら、メールアドレスの頭の 1 文字。どちらも無ければ「?」', () => {
      const { unmount, button } = renderMenu({ me: withUser({ name: '' }) })
      expect(button).toHaveTextContent('u')
      unmount()
      const again = renderMenu({ me: withUser({ name: '', email: '' }) })
      expect(again.button).toHaveTextContent('?')
    })

    test('名前が空白だけなら、メールアドレスの頭の 1 文字（丸を空にしない）', () => {
      const r = renderMenu({ me: withUser({ name: ' \u3000 ' }) })
      expect(r.button.textContent).toBe('u')
    })

    test('頭の 1 文字は、サロゲートペアの文字を割らない', () => {
      const r = renderMenu({ me: withUser({ name: '𠮷田' }) })
      expect(r.button).toHaveTextContent('𠮷')
      expect(r.button.textContent).toBe('𠮷')
    })
  })
})
