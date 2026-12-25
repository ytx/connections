import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { json, signedIn, stubApi } from '../../test/definitions'
import { renderWithProviders } from '../../test/render'
import TopBar from './TopBar'

type Bar = {
  current?: 'diagram' | 'plan'
  rooms?: { id: number; name: string }[]
  roomId?: number | null
  diagrams?: { id: number; name: string }[]
  diagramId?: number | null
  route?: string
}

function renderBar({
  current = 'diagram',
  rooms = [{ id: 4, name: '書斎' }, { id: 5, name: '居間' }],
  roomId = null,
  diagrams = [],
  diagramId = null,
  route = '/places/3',
}: Bar = {}) {
  const calls = stubApi({
    'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
    'POST /api/auth/logout': () => json({ ok: true }),
  })
  const r = renderWithProviders(
    <>
      <TopBar placeId={3} placeName="自宅" current={current} rooms={rooms} roomId={roomId} diagrams={diagrams} diagramId={diagramId} />
      <button type="button">外のボタン</button>
    </>,
    { route, me: signedIn },
  )
  return { ...r, calls }
}

describe('TopBar', () => {
  test('帯（navigation「場所」）に、一覧へ戻るリンク、場所の名前、「結線図」と「配置図」のリンク。結線図のページでは、部屋のメニューを出さない', () => {
    renderBar()
    const bar = screen.getByRole('navigation', { name: '場所' })
    expect(within(bar).getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
    expect(within(bar).getByRole('heading', { level: 1, name: '自宅' })).toBeInTheDocument()
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/3')
    expect(within(bar).getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan')
    expect(within(bar).getByRole('link', { name: '配置図' })).not.toHaveAttribute('aria-current')
    expect(within(bar).queryByRole('button', { name: /^部屋を選ぶ/ })).not.toBeInTheDocument()
  })

  test('配置図のページ：「配置図」に aria-current。部屋のメニューのボタンは、いまの部屋の名前（名前は「部屋を選ぶ」）', () => {
    renderBar({ current: 'plan', roomId: 5, route: '/places/3/plan/5' })
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '結線図' })).not.toHaveAttribute('aria-current')
    const button = screen.getByRole('button', { name: /^部屋を選ぶ/ })
    expect(button).toHaveTextContent('居間')
    // 開くのは ARIA の menu ではなく、リンクの並び。aria-haspopup は付けない。aria-controls は、開いているときだけ
    expect(button).not.toHaveAttribute('aria-haspopup')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).not.toHaveAttribute('aria-controls')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('開いているときだけ、ボタンの aria-controls が、開いた欄を指す', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const button = screen.getByRole('button', { name: /^部屋を選ぶ/ })
    await r.user.click(button)
    const id = button.getAttribute('aria-controls')
    expect(id).toBeTruthy()
    expect(document.getElementById(id!)).toContainElement(screen.getByRole('list', { name: '部屋を選ぶ' }))
    await r.user.click(button)
    expect(button).not.toHaveAttribute('aria-controls')
  })

  test('部屋のメニューを開くと、部屋のリンクが並ぶ（いまの部屋に aria-current）。押すと移り、閉じる', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const button = screen.getByRole('button', { name: /^部屋を選ぶ/ })
    await r.user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('list', { name: '部屋を選ぶ' })
    const links = within(list).getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('aria-current')])).toEqual([
      ['書斎', '/places/3/plan/4', 'page'],
      ['居間', '/places/3/plan/5', null],
    ])
    await r.user.click(links[1])
    expect(r.path()).toBe('/places/3/plan/5')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('部屋のメニュー：矢印キーで項目を移る。Esc で閉じてボタンへ戻る。外を押すと閉じる', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const button = screen.getByRole('button', { name: /^部屋を選ぶ/ })
    button.focus()
    await r.user.keyboard('{Enter}')
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '書斎' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '居間' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '書斎' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}')
    expect(screen.getByRole('link', { name: '居間' })).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
    expect(r.path()).toBe('/places/3/plan/4')
    await r.user.click(button)
    expect(screen.getByRole('list', { name: '部屋を選ぶ' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '外のボタン' }))
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
    // 外を押して閉じたときは、押した所にフォーカスが行く（ボタンへ戻さない）
    expect(screen.getByRole('button', { name: '外のボタン' })).toHaveFocus()
  })

  test('部屋が 1 つだけでも、メニューを出す。無い部屋を開いているときのボタンは「部屋を選ぶ」', () => {
    renderBar({ current: 'plan', rooms: [{ id: 4, name: '書斎' }], roomId: 99, route: '/places/3/plan/99' })
    expect(screen.getByRole('button', { name: /^部屋を選ぶ/ })).toHaveTextContent('部屋を選ぶ')
  })

  test('部屋が 1 つも無いとき（配置図の入口）は、メニューを出さない', () => {
    renderBar({ current: 'plan', rooms: [], route: '/places/3/plan' })
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('button', { name: /^部屋を選ぶ/ })).not.toBeInTheDocument()
  })

  test('全体のメニュー：開くと、アプリの名前、場所・定義・探す・アカウント、ログアウト。Esc で閉じ、ボタンへ戻る', async () => {
    const r = renderBar()
    const button = screen.getByRole('button', { name: 'メニュー' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
    await r.user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const nav = screen.getByRole('navigation', { name: 'メニュー' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['場所', '定義', '探す', 'アカウント'])
    expect(screen.getByRole('link', { name: 'connections' })).toHaveAttribute('href', '/places')
    expect(screen.getByRole('button', { name: 'ログアウト' })).toBeInTheDocument()
    await r.user.keyboard('{Tab}')
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  test('キーボード（Enter）で開き、外を押すと閉じる', async () => {
    const r = renderBar()
    screen.getByRole('button', { name: 'メニュー' }).focus()
    await r.user.keyboard('{Enter}')
    expect(screen.getByRole('navigation', { name: 'メニュー' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '外のボタン' }))
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
  })

  test('メニューのリンクで移ると閉じる', async () => {
    const r = renderBar()
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    await r.user.click(screen.getByRole('link', { name: '定義' }))
    expect(r.path()).toBe('/definitions')
    expect(screen.queryByRole('navigation', { name: 'メニュー' })).not.toBeInTheDocument()
  })

  test('ログアウト → ログアウトの API を呼ぶ', async () => {
    const r = renderBar()
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    await r.user.click(screen.getByRole('button', { name: 'ログアウト' }))
    await waitFor(() => expect(r.calls.map((c) => c.key)).toContain('POST /api/auth/logout'))
  })

  test('「種類で絞る」：ボタンは、いまの絞り方（「すべて」）。開くと、いまの URL に ?only= を付けたリンクが並ぶ（いまの項目に aria-current="true"）', async () => {
    const r = renderBar({ diagrams: [{ id: 7, name: '全体' }], diagramId: 7, route: '/places/3/diagrams/7' })
    const button = screen.getByRole('button', { name: /^種類で絞る/ })
    expect(button).toHaveTextContent('すべて')
    expect(button).not.toHaveAttribute('data-active')
    await r.user.click(button)
    const list = screen.getByRole('list', { name: '種類で絞る' })
    expect(within(list).getAllByRole('link').map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('aria-current')])).toEqual([
      ['すべて', '/places/3/diagrams/7', 'true'],
      ['USB', '/places/3/diagrams/7?only=usb', null],
      ['映像', '/places/3/diagrams/7?only=video', null],
      ['ネットワーク', '/places/3/diagrams/7?only=network', null],
      ['電源', '/places/3/diagrams/7?only=power', null],
      ['音声', '/places/3/diagrams/7?only=audio', null],
      ['そのほか', '/places/3/diagrams/7?only=other', null],
    ])
    await r.user.click(within(list).getByRole('link', { name: '電源' }))
    expect(r.path()).toBe('/places/3/diagrams/7?only=power')
    expect(screen.queryByRole('list', { name: '種類で絞る' })).not.toBeInTheDocument()
    // 選んで閉じたら、フォーカスはボタンへ戻る（同じページに残るので、キーボードで続けて選び直せる）
    expect(button).toHaveFocus()
    // 絞っていることが、ボタンの文と印で分かる
    expect(button).toHaveTextContent('電源')
    expect(button).toHaveAttribute('data-active', 'true')
    // 「すべて」で、絞るのをやめる
    await r.user.click(button)
    await r.user.click(within(screen.getByRole('list', { name: '種類で絞る' })).getByRole('link', { name: 'すべて' }))
    expect(r.path()).toBe('/places/3/diagrams/7')
  })

  test('絞っているとき（?only=power）：結線図・配置図の切り替えと、図・部屋のメニューのリンクに引き継ぐ。場所の外へのリンクには付けない', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4?only=power' })
    expect(screen.getByRole('button', { name: /^種類で絞る/ })).toHaveTextContent('電源')
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/3?only=power')
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan?only=power')
    expect(screen.getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
    await r.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '部屋を選ぶ' })).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/places/3/plan/4?only=power',
      '/places/3/plan/5?only=power',
    ])
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    const nav = screen.getByRole('navigation', { name: 'メニュー' })
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/places', '/definitions', '/catalog', '/account'])
  })

  test('結線図のメニューの項目にも引き継ぐ', async () => {
    const r = renderBar({
      diagrams: [
        { id: 7, name: '全体' },
        { id: 8, name: '机' },
      ],
      diagramId: 7,
      route: '/places/3/diagrams/7?only=usb',
    })
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '結線図を選ぶ' })).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/places/3/diagrams/7?only=usb',
      '/places/3/diagrams/8?only=usb',
    ])
  })

  test('知らない値（?only=hdmi）は「すべて」。リンクにも付けない', () => {
    renderBar({ route: '/places/3?only=hdmi' })
    expect(screen.getByRole('button', { name: /^種類で絞る/ })).toHaveTextContent('すべて')
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan')
  })

  test('全体のメニューの一番上に、場所の名前（文。幅の狭い画面では、帯から外し、ここで読む）', async () => {
    const r = renderBar()
    await r.user.click(screen.getByRole('button', { name: 'メニュー' }))
    const name = screen.getByText('自宅', { selector: '.global-menu-place' })
    expect(name.tagName).toBe('P')
    expect(name.parentElement?.firstElementChild).toBe(name)
  })

  test('メニューのボタンの名前に、いまの値が入る（開かなくても、読み上げで分かる）', () => {
    const { unmount } = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4?only=power' })
    expect(screen.getByRole('button', { name: '部屋を選ぶ：書斎' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '種類で絞る：電源' })).toBeInTheDocument()
    unmount()
    renderBar({ diagrams: [{ id: 7, name: '全体' }], diagramId: 7, route: '/places/3/diagrams/7?only=network' })
    expect(screen.getByRole('button', { name: '結線図を選ぶ：全体' })).toBeInTheDocument()
    // 狭い画面の短い名前（「ネット」）ではなく、元の名前
    expect(screen.getByRole('button', { name: '種類で絞る：ネットワーク' })).toBeInTheDocument()
  })

  test('絞っていなければ「種類で絞る：すべて」。無い部屋を開いているときは「部屋を選ぶ」だけ', () => {
    renderBar({ current: 'plan', rooms: [{ id: 4, name: '書斎' }], roomId: 99, route: '/places/3/plan/99' })
    expect(screen.getByRole('button', { name: '種類で絞る：すべて' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '部屋を選ぶ' })).toBeInTheDocument()
  })
})
