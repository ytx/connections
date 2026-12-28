import { screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { detailOf, failure, json, signedIn, stubApi } from '../test/definitions'
import { graphOf, placeOf, roomOf } from '../test/places'
import { renderWithProviders } from '../test/render'
import type { DiagramProps } from '../places/diagram/Diagram'
import { readLast, writeLast } from './lastOpened'
import { AppRoutes } from './routes'

// jsdom では React Flow の大きさを測れないので、結線図はにせものに替える
vi.mock('../places/diagram/Diagram', () => ({
  default: ({ boxes }: DiagramProps) => <p>{`にせものの図 ${boxes.length}`}</p>,
}))
// 配置図も同じ
vi.mock('../places/plan/Plan', () => ({
  default: () => <p>にせものの配置図</p>,
}))

const health = () => json({ ok: true, db: true, release: 'abcdef0123' })

function renderApp(route: string, handlers: Parameters<typeof stubApi>[0] = {}) {
  const calls = stubApi({
    'GET /api/health': health,
    'GET /api/places/1/graph': () => json(graphOf({ diagrams: [{ id: 1, name: '全体' }, { id: 2, name: '机' }], rooms: [roomOf({ id: 4 })] })),
    'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
    'GET /api/definitions': () => json({ definitions: [] }),
    ...handlers,
  })
  return { ...renderWithProviders(<AppRoutes />, { route, me: signedIn, root: true }), calls }
}

const banner = () => screen.getByRole('banner')

// 帯の中で、Tab で移る順の、要素の名前
function tabOrder(): string[] {
  const els = banner().querySelectorAll<HTMLElement>('a[href], button')
  return [...els].map((el) => el.getAttribute('aria-label') ?? el.textContent!.replace('▾', '').trim())
}

describe('AppShell（1 つの枠）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('結線図：帯に、ロゴ、場所の名前、切り替え、図のメニュー、絞り込み、メニューが、この順で並ぶ（DOM の順＝Tab の順。仮の入口「定義」「探す」は無い）', async () => {
    renderApp('/places/1/diagrams/2')
    await within(banner()).findByRole('button', { name: '結線図を選ぶ：机' })
    expect(tabOrder()).toEqual([
      'Connections（図へ戻る）',
      '自宅',
      '結線図',
      '配置図',
      '結線図を選ぶ：机',
      '種類で絞る：すべて',
      'メニュー',
    ])
    const bar = within(banner()).getByRole('navigation', { name: '場所' })
    expect(within(bar).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(bar).getByRole('link', { name: '配置図' })).not.toHaveAttribute('aria-current')
    // 場所の名前は、見出し（h1）の中のボタン
    expect(within(bar).getByRole('heading', { level: 1, name: '自宅' })).toContainElement(within(bar).getByRole('button', { name: '自宅' }))
  })

  test('配置図：部屋のメニューが、図のメニューの場所に出る', async () => {
    renderApp('/places/1/plan/4')
    await screen.findByText('にせものの配置図')
    expect(tabOrder()).toEqual([
      'Connections（図へ戻る）',
      '自宅',
      '結線図',
      '配置図',
      '部屋を選ぶ：書斎',
      '種類で絞る：すべて',
      'メニュー',
    ])
  })

  test('ロゴは、最後の図（/）へのリンク。画像は飾り（alt=""。名前を 2 度読まない）', async () => {
    renderApp('/places/1/diagrams/1')
    await screen.findByText('にせものの図 2')
    const logo = within(banner()).getByRole('link', { name: 'Connections（図へ戻る）' })
    expect(logo).toHaveAttribute('href', '/')
    const imgs = logo.querySelectorAll('img')
    expect(imgs.length).toBeGreaterThan(0)
    for (const img of imgs) expect(img).toHaveAttribute('alt', '')
  })

  test('図の画面を開くと、cx.last に書かれる（結線図・配置図）', async () => {
    const r = renderApp('/places/1/diagrams/2')
    await within(banner()).findByRole('button', { name: '結線図を選ぶ：机' })
    await waitFor(() => expect(readLast()).toEqual({ place: 1, view: 'diagram', id: 2 }))
    await r.user.click(within(banner()).getByRole('link', { name: '配置図' }))
    await screen.findByText('にせものの配置図')
    await waitFor(() => expect(readLast()).toEqual({ place: 1, view: 'plan', id: 4 }))
  })

  test('開けなかった場所（404）は、cx.last に書かない', async () => {
    writeLast({ place: 1, view: 'diagram', id: 1 })
    renderApp('/places/9', { 'GET /api/places/9/graph': () => failure(404, 'NOT_FOUND') })
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
    expect(readLast()).toEqual({ place: 1, view: 'diagram', id: 1 })
    // 枠（ロゴとメニュー）は残る
    expect(within(banner()).getByRole('button', { name: 'メニュー' })).toBeInTheDocument()
  })

  test('最後の図の id が消えていたら（Landing から来たとき）、その場所の入口へ移る', async () => {
    writeLast({ place: 1, view: 'diagram', id: 77 })
    const r = renderApp('/')
    await screen.findByText('にせものの図 2')
    expect(r.path()).toBe('/places/1/diagrams/1')
  })

  test('最後の部屋が消えていたら（Landing から来たとき）、その場所の配置図の入口へ移る', async () => {
    writeLast({ place: 1, view: 'plan', id: 99 })
    const r = renderApp('/')
    await screen.findByText('にせものの配置図')
    expect(r.path()).toBe('/places/1/plan/4')
  })

  test('Landing の印は、図が開けたら外す（後でその図が消えても、黙って入口へ移らない）。?m= とモーダルの印は残す', async () => {
    writeLast({ place: 1, view: 'diagram', id: 2 })
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ diagrams: [{ id: 1, name: '全体' }, { id: 2, name: '机' }] })),
      'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
    })
    const states: unknown[] = []
    function StateProbe() {
      states.push(useLocation().state)
      return null
    }
    const r = renderWithProviders(
      <>
        <AppRoutes />
        <StateProbe />
      </>,
      { route: '/account', me: signedIn, root: true },
    )
    expect(await screen.findByRole('dialog', { name: '設定' })).toBeInTheDocument()
    // 送られた直後は印がある
    await waitFor(() => expect(states).toContainEqual({ cxLanding: true }))
    await waitFor(() => expect(states.at(-1)).toBeNull())
    expect(r.path()).toBe('/places/1/diagrams/2?m=settings')
    expect(screen.getByRole('dialog', { name: '設定' })).toBeInTheDocument()
  })

  test('直接開いた URL の無い図は、これまでどおり「結線図が見つかりません」', async () => {
    renderApp('/places/1/diagrams/77')
    expect(await screen.findByRole('heading', { name: '結線図が見つかりません' })).toBeInTheDocument()
  })

  test('/ は、最後の図へ。?m= を付けて開いた /account は、設定のモーダル', async () => {
    writeLast({ place: 1, view: 'plan', id: 4 })
    const r = renderApp('/account')
    expect(await screen.findByRole('dialog', { name: '設定' })).toBeInTheDocument()
    await screen.findByText('にせものの配置図')
    expect(r.path()).toBe('/places/1/plan/4?m=settings')
  })

  test('結線図の入口へ送ったときも、?m= は残る', async () => {
    const r = renderApp('/places')
    expect(await screen.findByRole('dialog', { name: '場所' })).toBeInTheDocument()
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=places'))
  })

  test('場所の名前のボタン → 場所のモーダル（いまの場所の一覧）。名前のボタンで、その場所へ移り、モーダルは閉じる（?m= を残さない）', async () => {
    const r = renderApp('/places/1/diagrams/1', {
      'GET /api/places': () => json({ places: [placeOf({ id: 1 }), placeOf({ id: 2, name: '実家' })] }),
      'GET /api/places/2/graph': () => json(graphOf({ place: { id: 2, name: '実家' }, diagrams: [{ id: 5, name: '全体' }] })),
    })
    await screen.findByText('にせものの図 2')
    const placeButton = within(banner()).getByRole('button', { name: '自宅' })
    expect(placeButton).toHaveAttribute('aria-haspopup', 'dialog')
    await r.user.click(placeButton)
    const dialog = await screen.findByRole('dialog', { name: '場所' })
    expect(r.path()).toBe('/places/1/diagrams/1?m=places')
    await r.user.click(await within(dialog).findByRole('button', { name: '実家' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(r.path()).toBe('/places/2/diagrams/5'))
    expect(await within(banner()).findByRole('button', { name: '実家' })).toBeInTheDocument()
  })

  test('場所のモーダルの中で、名前を変える欄の Esc は、欄だけを閉じる（モーダルは残る）', async () => {
    const r = renderApp('/places/1/diagrams/1?m=places')
    const dialog = await screen.findByRole('dialog', { name: '場所' })
    await r.user.click(await within(dialog).findByRole('button', { name: '自宅の名前を変える' }))
    expect(within(dialog).getByRole('textbox', { name: '新しい名前' })).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(within(dialog).queryByRole('textbox', { name: '新しい名前' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '場所' })).toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/1?m=places')
  })

  test('古い URL /definitions/{id}：最後の図の上に、定義の内容のモーダルを開く（?m=def:{id}。置き換えで移る）', async () => {
    writeLast({ place: 1, view: 'diagram', id: 2 })
    const r = renderApp('/definitions/12', { 'GET /api/definitions/12': () => json({ definition: detailOf({ id: 12 }) }) })
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/2?m=def:12'))
    // 後ろは図の画面（机の図。実物は載っていない）
    expect(await screen.findByText('この図に載っている実物はありません。「一覧」から載せるか、一覧の上の「足す」から新しく足してください')).toBeInTheDocument()
  })

  test.each([
    ['/definitions/new', '/places/1/plan/4?m=def-new'],
    ['/definitions/12/edit', '/places/1/plan/4?m=def-edit:12'],
    ['/definitions/12/merge?other=3', '/places/1/plan/4?m=def-merge:12&other=3'],
    ['/definitions/12/merge', '/places/1/plan/4?m=def-merge:12'],
  ])('古い URL %s → %s', async (route, to) => {
    writeLast({ place: 1, view: 'plan', id: 4 })
    const r = renderApp(route, {
      'GET /api/definitions/12': () => json({ definition: detailOf({ id: 12 }) }),
      'GET /api/definitions/12/diff?other=3': () => failure(404, 'NOT_FOUND'),
    })
    await waitFor(() => expect(r.path()).toBe(to))
    // 読み込みの枠から中身へ替わる（モーダルの要素が入れ替わる）ので、いま出ているものを見る
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
  })

  test.each(['/definitions/abc', '/definitions/0', '/definitions/1e3/edit', '/definitions/012/merge'])(
    '古い URL の id が正の整数でない（%s）なら「ページが見つかりません」',
    async (route) => {
      const r = renderApp(route)
      expect(await screen.findByRole('heading', { name: 'ページが見つかりません' })).toBeInTheDocument()
      expect(r.path()).toBe(route)
    },
  )

  test.each(['/definitions', '/catalog'])('古い URL %s：最後の図へ送り、「定義」のモーダルを開く（?m=defs。置き換えで移る）。「足す」のタブは無い', async (route) => {
    writeLast({ place: 1, view: 'diagram', id: 2 })
    const r = renderApp(route, { 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }) })
    const dialog = await screen.findByRole('dialog', { name: '定義' })
    expect(within(dialog).getByRole('region', { name: '自分の定義' })).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: '探して取り込む' })).toBeInTheDocument()
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/2?m=defs'))
    expect(screen.queryByRole('tab', { name: '足す' })).not.toBeInTheDocument()
  })

  test('古い URL /catalog：最後の図が入口（図の id なし）でも、最初の図へ移った後に「定義」のモーダルが開いている。配置図でも同じ', async () => {
    writeLast({ place: 1, view: 'diagram', id: null })
    const r = renderApp('/catalog', { 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }) })
    expect(await screen.findByRole('dialog', { name: '定義' })).toBeInTheDocument()
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=defs'))
    r.unmount()
    writeLast({ place: 1, view: 'plan', id: null })
    const p = renderApp('/definitions', { 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }) })
    expect(await screen.findByRole('dialog', { name: '定義' })).toBeInTheDocument()
    await waitFor(() => expect(p.path()).toBe('/places/1/plan/4?m=defs'))
  })

  test('知らないパスは、枠の中に「ページが見つかりません」と、図へ戻るリンク（/）', async () => {
    const r = renderApp('/nowhere')
    expect(await screen.findByRole('heading', { name: 'ページが見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '図へ戻る' })).toHaveAttribute('href', '/')
    expect(within(banner()).getByRole('button', { name: 'メニュー' })).toBeInTheDocument()
    expect(r.path()).toBe('/nowhere')
  })

  test('画面の下に release: の表示は無い（メニュー（☰）に移った）', async () => {
    renderApp('/places/1/diagrams/1')
    await screen.findByText('にせものの図 2')
    expect(screen.queryByText(/^release:/)).not.toBeInTheDocument()
  })
})
