import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { signedIn, stubApi } from '../../test/definitions'
import { expectUniqueNames } from '../../test/names'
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
  const calls = stubApi({})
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
  test('帯（navigation「場所」）に、場所の名前（見出しの中のボタン）、「結線図」と「配置図」のリンク。仮の入口「定義」「探す」は無い。結線図のページでは、部屋のメニューを出さない', () => {
    renderBar()
    const bar = screen.getByRole('navigation', { name: '場所' })
    const heading = within(bar).getByRole('heading', { level: 1, name: '自宅' })
    expect(heading).toContainElement(within(bar).getByRole('button', { name: '自宅' }))
    expect(within(bar).queryByRole('link', { name: '定義' })).not.toBeInTheDocument()
    expect(within(bar).queryByRole('link', { name: '探す' })).not.toBeInTheDocument()
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/3')
    expect(within(bar).getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan')
    expect(within(bar).getByRole('link', { name: '配置図' })).not.toHaveAttribute('aria-current')
    expect(within(bar).queryByRole('button', { name: /^部屋を選ぶ/ })).not.toBeInTheDocument()
    // 古い帯の「場所の一覧へ」と、全体のメニューは無い
    expect(within(bar).queryByRole('link', { name: '場所の一覧へ' })).not.toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: 'メニュー' })).not.toBeInTheDocument()
  })

  test('場所の名前のボタン：aria-haspopup="dialog"。押すと場所のモーダル（?m=places。?only= は残り、履歴を 1 つ足す）', async () => {
    const r = renderBar({ route: '/places/3?only=usb' })
    const button = screen.getByRole('button', { name: '自宅' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    expect(button).toHaveAttribute('title', '場所を選ぶ・作る')
    await r.user.click(button)
    expect(r.path()).toBe('/places/3?only=usb&m=places')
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
    // いまの部屋に ✓ の印
    expect(links.map((l) => l.querySelector('svg') !== null)).toEqual([true, false])
    await r.user.click(links[1])
    expect(r.path()).toBe('/places/3/plan/5')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
  })

  test('「結線図」「配置図」は、アイコン（読み上げない）と文字。部屋の一覧に、同じ名前のリンクが 2 つ無い', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const bar = screen.getByRole('navigation', { name: '場所' })
    for (const name of ['結線図', '配置図']) {
      const link = within(bar).getByRole('link', { name })
      expect(link).toHaveTextContent(name)
      expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    await r.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    expectUniqueNames(screen.getByRole('list', { name: '部屋を選ぶ' }))
  })

  test('部屋のメニュー：矢印キーで項目を移る（最後の「部屋を管理…」も含む）。Esc で閉じてボタンへ戻る。外を押すと閉じる', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4' })
    const button = screen.getByRole('button', { name: /^部屋を選ぶ/ })
    button.focus()
    await r.user.keyboard('{Enter}')
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '書斎' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '居間' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('button', { name: '部屋を管理…' })).toHaveFocus()
    await r.user.keyboard('{ArrowDown}')
    expect(screen.getByRole('link', { name: '書斎' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}')
    expect(screen.getByRole('button', { name: '部屋を管理…' })).toHaveFocus()
    await r.user.keyboard('{ArrowUp}')
    expect(screen.getByRole('link', { name: '居間' })).toHaveFocus()
    // Tab でも、ほかの項目と同じに、「部屋を管理…」へ進む
    await r.user.tab()
    expect(screen.getByRole('button', { name: '部屋を管理…' })).toHaveFocus()
    await r.user.tab({ shift: true })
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

  test('部屋のメニューの最後に、区切り線と「部屋を管理…」（ボタン）。押すと、メニューを閉じて ?m=manage（?only= は残る）', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4?only=usb' })
    await r.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    const popup = screen.getByRole('list', { name: '部屋を選ぶ' }).parentElement!
    const manage = within(popup).getByRole('button', { name: '部屋を管理…' })
    expect(within(popup).getByRole('separator')).toBeInTheDocument()
    // 区切り線と管理は、項目の一覧の後
    expect(screen.getByRole('list', { name: '部屋を選ぶ' }).compareDocumentPosition(manage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(screen.getByRole('list', { name: '部屋を選ぶ' })).queryByRole('button')).not.toBeInTheDocument()
    await r.user.click(manage)
    expect(r.path()).toBe('/places/3/plan/4?only=usb&m=manage')
    expect(screen.queryByRole('list', { name: '部屋を選ぶ' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^部屋を選ぶ/ })).toHaveFocus()
  })

  test('結線図のメニューの最後は「結線図を管理…」。押すと ?m=manage', async () => {
    const r = renderBar({ diagrams: [{ id: 7, name: '全体' }], diagramId: 7, route: '/places/3/diagrams/7' })
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '結線図を選ぶ' })).getAllByRole('link').map((l) => l.textContent)).toEqual(['全体'])
    await r.user.click(screen.getByRole('button', { name: '結線図を管理…' }))
    expect(r.path()).toBe('/places/3/diagrams/7?m=manage')
  })

  test.each([
    ['plan', '部屋を選ぶ', '部屋を管理…', '/places/3/plan'],
    ['diagram', '結線図を選ぶ', '結線図を管理…', '/places/3'],
  ] as const)('%s：1 つも無いとき（入口）も、メニューを出す。ボタンは「%s」、項目は「管理…」だけ（区切り線は無い）', async (current, label, manage, route) => {
    const r = renderBar({ current, rooms: [], diagrams: [], route })
    expect(screen.getByRole('link', { name: current === 'plan' ? '配置図' : '結線図' })).toHaveAttribute('aria-current', 'page')
    const button = screen.getByRole('button', { name: label })
    expect(button).toHaveTextContent(label)
    await r.user.click(button)
    const popup = document.getElementById(button.getAttribute('aria-controls')!)!
    expect(within(popup).queryByRole('link')).not.toBeInTheDocument()
    expect(within(popup).queryByRole('separator')).not.toBeInTheDocument()
    expect(within(popup).getAllByRole('button').map((b) => b.textContent)).toEqual([manage])
    await r.user.click(within(popup).getByRole('button', { name: manage }))
    expect(r.path()).toBe(`${route}?m=manage`)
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
    // いまの項目には、色と太字だけでなく、形の印（✓）。ほかの項目には無い
    const marks = within(list).getAllByRole('link').map((l) => l.querySelector('svg') !== null)
    expect(marks).toEqual([true, false, false, false, false, false, false])
    expect(within(list).getByRole('link', { name: 'すべて' }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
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

  test('絞っているとき（?only=power）：結線図・配置図の切り替えと、図・部屋のメニューのリンクに引き継ぐ', async () => {
    const r = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4?only=power' })
    expect(screen.getByRole('button', { name: /^種類で絞る/ })).toHaveTextContent('電源')
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/3?only=power')
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/3/plan?only=power')
    await r.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '部屋を選ぶ' })).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/places/3/plan/4?only=power',
      '/places/3/plan/5?only=power',
    ])
  })

  test('結線図のメニューに、同じ名前の項目が 2 つ無い', async () => {
    const r = renderBar({
      diagrams: [
        { id: 7, name: '全体' },
        { id: 8, name: '書斎' },
      ],
      diagramId: 7,
      route: '/places/3/diagrams/7',
    })
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    expectUniqueNames(screen.getByRole('list', { name: '結線図を選ぶ' }))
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

  test('メニューのボタンの名前に、いまの値が入る（開かなくても、読み上げで分かる）', () => {
    const { unmount } = renderBar({ current: 'plan', roomId: 4, route: '/places/3/plan/4?only=power' })
    expect(screen.getByRole('button', { name: '部屋を選ぶ：書斎' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '種類で絞る：電源（絞り込み中）' })).toBeInTheDocument()
    unmount()
    renderBar({ diagrams: [{ id: 7, name: '全体' }], diagramId: 7, route: '/places/3/diagrams/7?only=network' })
    expect(screen.getByRole('button', { name: '結線図を選ぶ：全体' })).toBeInTheDocument()
    // 狭い画面の短い名前（「ネット」）ではなく、元の名前
    expect(screen.getByRole('button', { name: '種類で絞る：ネットワーク（絞り込み中）' })).toBeInTheDocument()
  })

  test('絞っているとき、絞り込みのボタンに、色だけでない印（.pick-menu-dot。読み上げには名前の「絞り込み中」で伝える）。絞っていなければ、印も「絞り込み中」も無い', () => {
    const { unmount } = renderBar({ route: '/places/3?only=usb' })
    const on = screen.getByRole('button', { name: /^種類で絞る/ })
    expect(on).toHaveAccessibleName('種類で絞る：USB（絞り込み中）')
    expect(on.querySelector('.pick-menu-dot')).toHaveAttribute('aria-hidden', 'true')
    unmount()
    renderBar()
    const off = screen.getByRole('button', { name: /^種類で絞る/ })
    expect(off).toHaveAccessibleName('種類で絞る：すべて')
    expect(off.querySelector('.pick-menu-dot')).toBeNull()
  })

  test('絞り込みのボタンは、じょうごのアイコン（読み上げない）。絞っていないときは、説明（title）に「種類で絞る」。絞っているときは title を付けない（名前が見える）', () => {
    const { unmount } = renderBar()
    const off = screen.getByRole('button', { name: /^種類で絞る/ })
    expect(off.querySelector('.pick-menu-prefix svg')).toHaveAttribute('aria-hidden', 'true')
    expect(off).toHaveAttribute('title', '種類で絞る')
    expect(off).not.toHaveTextContent('絞る')
    unmount()
    renderBar({ route: '/places/3?only=power' })
    const on = screen.getByRole('button', { name: /^種類で絞る/ })
    expect(on.querySelector('.pick-menu-prefix svg')).toHaveAttribute('aria-hidden', 'true')
    expect(on).not.toHaveAttribute('title')
    expect(on).toHaveTextContent('電源')
  })

  test('絞っていなければ「種類で絞る：すべて」。無い部屋を開いているときは「部屋を選ぶ」だけ', () => {
    renderBar({ current: 'plan', rooms: [{ id: 4, name: '書斎' }], roomId: 99, route: '/places/3/plan/99' })
    expect(screen.getByRole('button', { name: '種類で絞る：すべて' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '部屋を選ぶ' })).toBeInTheDocument()
  })

  // 読み取り専用の画面（公開リンク、通信がないとき）が使う。既定は、どちらも出す
  test('manage={false}：結線図のメニューに「結線図を管理…」を出さない（図の項目は出す）。部屋のメニューも同じ', async () => {
    stubApi({})
    const r = renderWithProviders(
      <TopBar placeId={3} placeName="自宅" current="diagram" diagrams={[{ id: 7, name: '全体' }]} diagramId={7} manage={false} />,
      { route: '/places/3/diagrams/7', me: signedIn },
    )
    await r.user.click(screen.getByRole('button', { name: /^結線図を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '結線図を選ぶ' })).getAllByRole('link').map((l) => l.textContent)).toEqual(['全体'])
    expect(screen.queryByRole('button', { name: '結線図を管理…' })).not.toBeInTheDocument()
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    r.unmount()
    const plan = renderWithProviders(
      <TopBar placeId={3} placeName="自宅" current="plan" rooms={[{ id: 4, name: '書斎' }]} roomId={4} manage={false} />,
      { route: '/places/3/plan/4', me: signedIn },
    )
    await plan.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    expect(screen.queryByRole('button', { name: '部屋を管理…' })).not.toBeInTheDocument()
  })

  test('manage={false} で、図が 1 つも無いときは、結線図のメニューを出さない（項目が無い）', () => {
    stubApi({})
    renderWithProviders(<TopBar placeId={3} placeName="自宅" current="diagram" diagrams={[]} manage={false} />, { route: '/places/3', me: signedIn })
    expect(screen.queryByRole('button', { name: /^結線図を選ぶ/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '結線図' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^種類で絞る/ })).toBeInTheDocument()
  })

  test('places={false}：場所の名前は見出しの文だけ（場所を選ぶボタンにしない）', () => {
    stubApi({})
    renderWithProviders(<TopBar placeId={3} placeName="自宅" current="diagram" places={false} />, { route: '/places/3', me: signedIn })
    const bar = screen.getByRole('navigation', { name: '場所' })
    expect(within(bar).getByRole('heading', { level: 1, name: '自宅' })).toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: '自宅' })).not.toBeInTheDocument()
  })
})
