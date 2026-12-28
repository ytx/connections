import { act, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { noteResponse } from '../api/offline'
import type { Me } from '../api/session'
import { json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import MainMenu from './MainMenu'

const admin: Me = { ...signedIn, user: { ...signedIn.user!, is_admin: true } }

// OS の配色を差し替える（jsdom には matchMedia が無い）
function stubOsTheme(dark: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' ? dark : false, media: q }))
}

function renderMenu({ me = signedIn, release = 'abcdef0123456789', route = '/places/1/diagrams/2?only=usb' } = {}) {
  stubApi({ 'GET /api/health': () => json({ ok: true, db: true, release }) })
  const r = renderWithProviders(
    <>
      <MainMenu />
      <button type="button">外のボタン</button>
    </>,
    { route, me },
  )
  return { ...r, button: screen.getByRole('button', { name: 'メニュー' }) }
}

// メニューの中の、項目と区切り線の並び（読み上げの名前）
function rolesOf(menu: HTMLElement): string[] {
  const out: string[] = []
  for (const el of menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="separator"], .main-menu-version')) {
    if (el.getAttribute('role') === 'separator') out.push('---')
    else if (el.classList.contains('main-menu-version')) out.push(`(${el.textContent})`)
    else {
      const by = el.getAttribute('aria-labelledby')
      out.push(el.getAttribute('aria-label') ?? (by ? document.getElementById(by)! : el).textContent!.trim())
    }
  }
  return out
}

describe('MainMenu', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    stubOsTheme(false)
  })
  afterEach(() => {
    noteResponse(null)
    vi.unstubAllGlobals()
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  test('ボタン：名前と説明は「メニュー」。aria-haspopup="menu"。開くと role="menu"', async () => {
    const r = renderMenu()
    expect(r.button).toHaveAttribute('aria-haspopup', 'menu')
    expect(r.button).toHaveAttribute('aria-expanded', 'false')
    expect(r.button).toHaveAttribute('title', 'メニュー')
    await r.user.click(r.button)
    expect(r.button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu', { name: 'メニュー' })).toBeInTheDocument()
  })

  test('項目の並び：日・英と配色の行、バージョン、定義、設定、マニュアル、リリースノート。名前、写真、ログアウト、管理は無い', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    const menu = screen.getByRole('menu')
    expect(await within(menu).findByText('v abcdef0')).toBeInTheDocument()
    expect(rolesOf(menu)).toEqual(['日本語 / English', 'ダークにする', '(v abcdef0)', '---', '定義', '設定', '---', 'マニュアル', 'リリースノート'])
    // バージョンは項目でなく、メニューの説明
    expect(menu).toHaveAccessibleDescription('v abcdef0')
    expect(screen.queryByRole('menuitem', { name: /ログアウト|管理/ })).not.toBeInTheDocument()
    expect(menu.querySelector('img')).toBeNull()
  })

  test('管理者には「管理」（設定の下）。押すと、メニューを閉じて ?m=review を開く', async () => {
    const r = renderMenu({ me: admin })
    await r.user.click(r.button)
    expect(rolesOf(screen.getByRole('menu'))).toEqual([
      '日本語 / English',
      'ダークにする',
      '(v abcdef0)',
      '---',
      '定義',
      '設定',
      '管理',
      '---',
      'マニュアル',
      'リリースノート',
    ])
    await r.user.click(screen.getByRole('menuitem', { name: '管理' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/2?only=usb&m=review')
  })

  test('押せない 3 つ（日本語 / English、マニュアル、リリースノート）：aria-disabled と説明「準備中」。押しても何も起きず、閉じない', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    for (const name of ['日本語 / English', 'マニュアル', 'リリースノート']) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toHaveAttribute('aria-disabled', 'true')
      expect(item).toHaveAccessibleDescription('準備中')
      expect(within(item).getByText('準備中')).toBeVisible()
      await r.user.click(item)
      item.focus()
      await r.user.keyboard('{Enter}')
      expect(screen.getByRole('menu')).toBeInTheDocument()
      expect(r.path()).toBe('/places/1/diagrams/2?only=usb')
    }
    expect(screen.getByRole('menuitem', { name: '設定' })).not.toHaveAttribute('aria-disabled')
  })

  test('開くと最初の項目へ焦点。矢印のキーで移る（端では反対の端へ）。Home・End', async () => {
    const r = renderMenu()
    r.button.focus()
    await r.user.keyboard('{Enter}')
    expect(screen.getByRole('menuitem', { name: '日本語 / English' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'ダークにする' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: '定義' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: '設定' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}')
    expect(screen.getByRole('menuitem', { name: 'リリースノート' })).toHaveFocus()
    await r.user.keyboard('{Home}')
    expect(screen.getByRole('menuitem', { name: '日本語 / English' })).toHaveFocus()
    await r.user.keyboard('{End}')
    expect(screen.getByRole('menuitem', { name: 'リリースノート' })).toHaveFocus()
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

  test('Space：押せない項目は何も起きず閉じない。配色のボタンは入れ替わる', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    for (const name of ['日本語 / English', 'マニュアル', 'リリースノート']) {
      screen.getByRole('menuitem', { name }).focus()
      await r.user.keyboard(' ')
      expect(screen.getByRole('menu')).toBeInTheDocument()
      expect(r.path()).toBe('/places/1/diagrams/2?only=usb')
    }
    expect(document.documentElement).not.toHaveAttribute('data-theme')
    screen.getByRole('menuitem', { name: 'ダークにする' }).focus()
    await r.user.keyboard(' ')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(screen.getByRole('menuitem', { name: 'ライトにする' })).toHaveFocus()
    expect(screen.getByRole('menu')).toBeInTheDocument()
  })

  test('Esc で閉じて、焦点は ☰ へ戻る。外を押しても閉じる', async () => {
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

  test('配色のボタン：押すたびに <html data-theme> が入れ替わり、覚える。アイコンと読み上げの名前も替わる。メニューは閉じない', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    const toggle = screen.getByRole('menuitem', { name: 'ダークにする' })
    expect(toggle).toHaveAttribute('title', 'ダークにする')
    // いまの配色（ライト）のアイコン（太陽）
    expect(toggle.querySelector('[data-icon="sun"]')).not.toBeNull()
    await r.user.click(toggle)
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(localStorage.getItem('cx.theme')).toBe('dark')
    expect(toggle).toHaveAccessibleName('ライトにする')
    expect(toggle.querySelector('[data-icon="moon"]')).not.toBeNull()
    expect(screen.getByRole('menu')).toBeInTheDocument()
    // キーボード（Enter）でも
    toggle.focus()
    await r.user.keyboard('{Enter}')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(toggle).toHaveAccessibleName('ダークにする')
    expect(toggle).toHaveFocus()
  })

  test('配色のボタン：OS がダークで、OS に合わせているときは「ライトにする」', async () => {
    stubOsTheme(true)
    const r = renderMenu()
    await r.user.click(r.button)
    await r.user.click(screen.getByRole('menuitem', { name: 'ライトにする' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })

  test('復元用のキーがまだ無い：☰ に小さな丸。説明は「復元用のキーを、まだダウンロードしていません」。「設定」の項目にも、同じ文（名前は「設定」のまま）', async () => {
    const r = renderMenu()
    const note = '復元用のキーを、まだダウンロードしていません'
    expect(r.button).toHaveAccessibleName('メニュー')
    expect(r.button).toHaveAccessibleDescription(note)
    expect(r.button.querySelector('.main-menu-dot')).not.toBeNull()
    await r.user.click(r.button)
    const item = screen.getByRole('menuitem', { name: '設定' })
    expect(item).toHaveAccessibleDescription(note)
    expect(within(item).getByText(note)).toBeVisible()
  })

  test('復元用のキーがある：印も文も無い', async () => {
    const r = renderMenu({ me: { ...signedIn, user: { ...signedIn.user!, has_key: true } } })
    expect(r.button).not.toHaveAttribute('aria-describedby')
    expect(r.button.querySelector('.main-menu-dot')).toBeNull()
    await r.user.click(r.button)
    const item = screen.getByRole('menuitem', { name: '設定' })
    expect(item).not.toHaveAttribute('aria-describedby')
    expect(screen.queryByText('復元用のキーを、まだダウンロードしていません')).not.toBeInTheDocument()
  })

  test('「設定」：メニューを閉じて、設定のモーダルを開く（?m=settings。?only= は残る）。焦点は ☰ へ', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    await r.user.click(screen.getByRole('menuitem', { name: '設定' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/2?only=usb&m=settings')
    expect(r.button).toHaveFocus()
  })

  test('「定義」：アイコンつき。メニューを閉じて、定義のモーダルを開く（?m=defs。?only= は残る）。焦点は ☰ へ', async () => {
    const r = renderMenu()
    await r.user.click(r.button)
    const item = screen.getByRole('menuitem', { name: '定義' })
    expect(item.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(item).not.toHaveAttribute('aria-disabled')
    await r.user.click(item)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/2?only=usb&m=defs')
    expect(r.button).toHaveFocus()
  })

  test('通信がない（控えを使っている）とき：「定義」「設定」「管理」は押せない。説明は「通信がないため、開けません」。押しても何も起きず、閉じない', async () => {
    // 通信がないので、バージョンの問い合わせも届かない（控えの印は変わらない）
    stubApi({
      'GET /api/health': () => {
        throw new TypeError('network')
      },
    })
    noteResponse('2026-12-27T01:02:03.000Z')
    const r = renderWithProviders(<MainMenu />, { route: '/places/1/diagrams/2', me: admin })
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    for (const name of ['定義', '設定', '管理']) {
      const item = screen.getByRole('menuitem', { name })
      expect(item).toHaveAttribute('aria-disabled', 'true')
      expect(item).toHaveAccessibleDescription('通信がないため、開けません')
      expect(within(item).getByText('通信がないため、開けません')).toBeVisible()
      await r.user.click(item)
      item.focus()
      await r.user.keyboard('{Enter}')
      expect(screen.getByRole('menu')).toBeInTheDocument()
      expect(r.path()).toBe('/places/1/diagrams/2')
    }
    // 復元用のキーの文は、押せない間は出さない（説明は 1 つ）
    expect(screen.queryByText('復元用のキーを、まだダウンロードしていません', { selector: '.main-menu-note' })).not.toBeInTheDocument()
    // 配色は、通信がなくても変えられる
    expect(screen.getByRole('menuitem', { name: 'ダークにする' })).not.toHaveAttribute('aria-disabled')
  })

  test('通信が戻る（控えの印が null になる）と、「定義」「設定」は、また押せる', async () => {
    stubApi({
      'GET /api/health': () => {
        throw new TypeError('network')
      },
    })
    noteResponse('2026-12-27T01:02:03.000Z')
    const r = renderWithProviders(<MainMenu />, { route: '/places/1/diagrams/2', me: signedIn })
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    expect(screen.getByRole('menuitem', { name: '設定' })).toHaveAttribute('aria-disabled', 'true')
    act(() => noteResponse(null))
    expect(screen.getByRole('menuitem', { name: '定義' })).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('menuitem', { name: '設定' })).not.toHaveAttribute('aria-disabled')
  })
})
