import { act, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../test/definitions'
import { renderWithProviders } from '../../test/render'
import { usePanel } from './usePanel'
import Workspace from './Workspace'

// matchMedia を差し替える（jsdom には無い）。width を変えて change を知らせると、幅が変わったときの動きを確かめられる
let width = 1280
const listeners = new Set<() => void>()
function stubWidth(w: number) {
  width = w
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('max-width') && width < 768
    },
    media: query,
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }))
}
function resize(w: number) {
  act(() => {
    width = w
    listeners.forEach((f) => f())
  })
}

// タブの中身。入力を持つ（幅を変えても、書きかけが残るかを確かめる）
function Field({ label }: { label: string }) {
  const [v, setV] = useState('')
  return (
    <label>
      {label}
      <input value={v} onChange={(e) => setV(e.target.value)} />
    </label>
  )
}

// 本物と同じく、usePanel の値を Workspace に渡す。reveal を外から呼べるように、ボタンを置く
function Harness({ current = 'diagram', empty = false }: { current?: 'diagram' | 'plan'; empty?: boolean }) {
  const panel = usePanel()
  return (
    <>
      <Workspace
        placeId={3}
        placeName="自宅"
        current={current}
        diagrams={[{ id: 7, name: '全体' }]}
        diagramId={7}
        rooms={[{ id: 4, name: '書斎' }]}
        roomId={4}
        noticeLabel="図の知らせ"
        tabs={
          empty
            ? []
            : [
                { id: 'list', label: '一覧', content: <p>一覧の中身</p> },
                { id: 'add', label: '足す', content: <Field label="足すの欄" /> },
                { id: 'selection', label: '詳細', content: <Field label="詳細の欄" /> },
              ]
        }
        tab={panel.tab}
        onTab={panel.setTab}
        upper={panel.upper}
        onUpper={panel.setUpper}
        open={panel.open}
        onOpenChange={panel.setOpen}
      >
        <div role="region" aria-label="図のにせもの" />
      </Workspace>
      <button type="button" onClick={() => panel.reveal('selection')}>
        何かを選ぶ
      </button>
    </>
  )
}

const draw = (o: { current?: 'diagram' | 'plan'; route?: string; empty?: boolean } = {}) =>
  renderWithProviders(<Harness current={o.current} empty={o.empty} />, { route: o.route ?? '/places/3/diagrams/7', me: signedIn })

const tablist = () => screen.getByRole('tablist', { name: 'パネルのタブ' })
const tab = (name: string) => within(tablist()).getByRole('tab', { name })
const views = () => screen.getByRole('navigation', { name: '図の切り替え' })
const bottomBar = () => tablist().closest('.bottom-bar') as HTMLElement

describe('下の帯（幅 768 px 未満）', () => {
  beforeEach(() => {
    localStorage.clear()
    listeners.clear()
    stubWidth(390)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  test('下の帯に、「結線図」「配置図」の切り替え（nav）、区切り、パネルのタブ（tablist）が、この順に並ぶ。タブはパネルの中に無い（1 組だけ）', () => {
    draw()
    expect(bottomBar()).not.toBeNull()
    expect(bottomBar()).toContainElement(views())
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    expect(within(panel).queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getAllByRole('tablist')).toHaveLength(1)
    expect(within(tablist()).getAllByRole('tab').map((t) => t.textContent)).toEqual(['一覧', '足す', '詳細'])
    // 切り替えのリンクは tablist の外。並びは、切り替え → 区切り → タブ
    expect(within(tablist()).queryByRole('link')).not.toBeInTheDocument()
    const separator = bottomBar().querySelector('.bottom-bar-separator') as HTMLElement
    expect(separator).toHaveAttribute('aria-hidden', 'true')
    expect(views().compareDocumentPosition(separator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(separator.compareDocumentPosition(tablist()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // どれもアイコン（読み上げには出ない）と、見える文字
    for (const item of [...within(views()).getAllByRole('link'), ...within(tablist()).getAllByRole('tab')]) {
      expect(item.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
  })

  test('パネルが無い（図や部屋が 0 個の）画面では、区切りもタブの置き場も出さない（切り替えだけ）', () => {
    draw({ empty: true })
    const bar = views().closest('.bottom-bar') as HTMLElement
    expect(screen.queryByRole('complementary', { name: 'パネル' })).not.toBeInTheDocument()
    expect(bar.querySelector('.bottom-bar-separator')).toBeNull()
    expect(bar.querySelector('.bottom-bar-tabs')).toBeNull()
  })

  test('「結線図」「配置図」：いま見ているほうに aria-current="page"。行き先は、それぞれの入口（?only= を引き継ぐ）', () => {
    draw({ current: 'plan', route: '/places/3/plan/4?only=power' })
    const diagramLink = within(views()).getByRole('link', { name: '結線図' })
    const planLink = within(views()).getByRole('link', { name: '配置図' })
    expect(planLink).toHaveAttribute('aria-current', 'page')
    expect(diagramLink).not.toHaveAttribute('aria-current')
    expect(diagramLink).toHaveAttribute('href', '/places/3?only=power')
    expect(planLink).toHaveAttribute('href', '/places/3/plan?only=power')
    // 上の帯（navigation「場所」）には、切り替えのリンクを出さない
    expect(within(screen.getByRole('navigation', { name: '場所' })).queryByRole('link', { name: '結線図' })).not.toBeInTheDocument()
  })

  test('上の帯には、場所の名前と絞り込み。図を選ぶメニューは、その下の 1 行（.app-bar-subrow）', () => {
    draw()
    const nav = screen.getByRole('navigation', { name: '場所' })
    expect(within(nav).getByRole('button', { name: '自宅' })).toBeInTheDocument()
    const pick = within(nav).getByRole('button', { name: '結線図を選ぶ：全体' })
    expect(pick.closest('.app-bar-subrow')).not.toBeNull()
    expect(within(nav).getByRole('button', { name: /^種類で絞る/ }).closest('.app-bar-subrow')).toBeNull()
  })

  test('閉じた形で始まる。タブを押すと開き、同じタブをもう一度押すと閉じる（選んだタブは保ち、aria-expanded で閉じたことを伝える）', async () => {
    const r = draw()
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    // はじめのタブは「一覧」（何も選んでいないと「詳細」は空のため）
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    expect(tab('一覧')).toHaveAttribute('aria-expanded', 'false')
    await r.user.click(tab('足す'))
    expect(screen.getByRole('tabpanel', { name: '足す' })).toBeVisible()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(tab('足す')).toHaveAttribute('aria-expanded', 'true')
    expect(tab('足す')).toHaveAttribute('aria-controls', screen.getByRole('tabpanel', { name: '足す' }).id)
    expect(tab('一覧')).toHaveAttribute('aria-expanded', 'false')
    await r.user.click(tab('足す'))
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(tab('足す')).toHaveAttribute('aria-expanded', 'false')
    // 別のタブを押すと、そのタブで開く
    await r.user.click(tab('一覧'))
    expect(screen.getByText('一覧の中身')).toBeVisible()
    await r.user.click(tab('詳細'))
    expect(screen.getByRole('tabpanel', { name: '詳細' })).toContainElement(screen.getByRole('textbox', { name: '詳細の欄' }))
  })

  test('開いているときだけ、パネルの上の端に「パネルをたたむ」。押すと閉じ、焦点は選んでいるタブへ。▴▾ の開閉のボタンは無い', async () => {
    const r = draw()
    expect(screen.queryByRole('button', { name: 'パネルを開く' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'パネルをたたむ' })).not.toBeInTheDocument()
    await r.user.click(tab('一覧'))
    const closer = within(screen.getByRole('complementary', { name: 'パネル' })).getByRole('button', { name: 'パネルをたたむ' })
    expect(closer).toHaveAttribute('title', 'パネルをたたむ')
    await r.user.click(closer)
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(tab('一覧')).toHaveFocus()
  })

  test('矢印キーでタブを移る（端で回る。Home と End）。選ばれていないタブは Tab で止まらない', async () => {
    const r = draw()
    tab('一覧').focus()
    await r.user.keyboard('{ArrowRight}')
    expect(tab('足す')).toHaveFocus()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    await r.user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(tab('詳細')).toHaveFocus()
    await r.user.keyboard('{Home}')
    expect(tab('一覧')).toHaveFocus()
    await r.user.keyboard('{End}')
    expect(tab('詳細')).toHaveFocus()
    expect(tab('詳細')).toHaveAttribute('tabindex', '0')
    expect(tab('一覧')).toHaveAttribute('tabindex', '-1')
  })

  test('何かを選ぶと（reveal）、閉じていても「詳細」に切り替わって開く', async () => {
    const r = draw()
    await r.user.click(tab('足す'))
    await r.user.click(tab('足す'))
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '何かを選ぶ' }))
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toBeVisible()
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    expect(tab('詳細')).toHaveAttribute('aria-expanded', 'true')
  })

  test('幅をまたいでも、詳細の書きかけが消えない。上の段のタブと、狭い幅のタブは、それぞれ保つ', async () => {
    const r = draw()
    await r.user.click(tab('詳細'))
    await r.user.type(screen.getByRole('textbox', { name: '詳細の欄' }), '書きかけ')
    const field = screen.getByRole('textbox', { name: '詳細の欄' })

    resize(1280)
    // 広い幅：詳細は下の段に出たまま（同じ欄）。上の段は、はじめの「一覧」
    const detail = screen.getByRole('region', { name: '詳細' })
    expect(within(detail).getByRole('textbox', { name: '詳細の欄' })).toBe(field)
    expect(field).toHaveValue('書きかけ')
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    await r.user.click(tab('足す'))

    resize(390)
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    expect(tab('詳細')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toBe(field)
    expect(field).toHaveValue('書きかけ')

    resize(1280)
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toBe(field)
  })

  test('幅を 390 → 1280 → 390 と変えても、開いていたタブと、書きかけと、図の枠が保たれる', async () => {
    const r = draw()
    await r.user.click(tab('足す'))
    await r.user.type(screen.getByRole('textbox', { name: '足すの欄' }), '書きかけ')
    const frame = screen.getByRole('region', { name: '図のにせもの' })

    resize(1280)
    // 広い幅：タブはパネルの上。下の帯は無い。上の段は、広い幅のタブ（はじめの「一覧」）
    expect(within(screen.getByRole('complementary', { name: 'パネル' })).getByRole('tablist')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '図の切り替え' })).not.toBeInTheDocument()
    expect(document.querySelector('.bottom-bar')).toBeNull()
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    // 「足す」の中身は、隠したまま残る
    expect(screen.getByDisplayValue('書きかけ')).not.toBeVisible()

    resize(390)
    expect(bottomBar()).not.toBeNull()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(tab('足す')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('textbox', { name: '足すの欄' })).toHaveValue('書きかけ')
    // 図は作り直さない（同じ要素のまま）
    expect(screen.getByRole('region', { name: '図のにせもの' })).toBe(frame)
  })
})

describe('広い幅（768 px 以上）', () => {
  beforeEach(() => {
    localStorage.clear()
    listeners.clear()
    stubWidth(1280)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  test('タブはパネルの上。下の帯は無く、「結線図」「配置図」と図のメニューは上の帯のまま（下の 1 行は無い）', () => {
    draw()
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    expect(within(panel).getByRole('tablist', { name: 'パネルのタブ' })).toBeInTheDocument()
    expect(document.querySelector('.bottom-bar')).toBeNull()
    expect(screen.queryByRole('navigation', { name: '図の切り替え' })).not.toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: '場所' })
    expect(within(nav).getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('button', { name: '結線図を選ぶ：全体' }).closest('.app-bar-subrow')).toBeNull()
  })

  test('開いているタブをもう一度押しても、閉じない（広い幅の動きは変えない）', async () => {
    const r = draw()
    await r.user.click(tab('一覧'))
    expect(screen.getByText('一覧の中身')).toBeVisible()
    expect(tab('一覧')).not.toHaveAttribute('aria-expanded')
  })

  test('何かを選ぶと（reveal）、たたんであれば開く。上の段のタブは変えない', async () => {
    const r = draw()
    await r.user.click(tab('足す'))
    await r.user.click(screen.getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '何かを選ぶ' }))
    expect(within(screen.getByRole('region', { name: '詳細' })).getByRole('textbox', { name: '詳細の欄' })).toBeVisible()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
  })
})
