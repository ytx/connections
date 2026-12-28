import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import SidePanel from './SidePanel'
import type { PanelTab, PanelTabId } from './usePanel'

function stubWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width') && width < 768,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

// タブの中身。入力を持つ（タブを替えて戻ったときに残るかを確かめる）
function Field({ label }: { label: string }) {
  const [v, setV] = useState('')
  return (
    <label>
      {label}
      <input value={v} onChange={(e) => setV(e.target.value)} />
    </label>
  )
}

const tabs: PanelTab[] = [
  { id: 'list', label: '一覧', content: <Field label="一覧の欄" /> },
  { id: 'selection', label: '詳細', content: <Field label="詳細の欄" /> },
]

function Harness({ initialOpen = true, initialTab = 'list', widthHandle }: { initialOpen?: boolean; initialTab?: PanelTabId; widthHandle?: ReactNode }) {
  const [tab, setTab] = useState<PanelTabId>(initialTab)
  const [open, setOpen] = useState(initialOpen)
  return <SidePanel tabs={tabs} tab={tab} onTab={setTab} open={open} onOpenChange={setOpen} widthHandle={widthHandle} />
}

const detail = () => screen.getByRole('region', { name: '詳細' })
// 隠れているとき（たたんだ・別のタブ）も、同じ欄を取る
const listField = () => screen.getByLabelText<HTMLInputElement>('一覧の欄')

describe('SidePanel（広い画面）', () => {
  beforeEach(() => stubWidth(1280))
  afterEach(() => vi.unstubAllGlobals())

  test('上の段のタブは「一覧」1 つなので、タブの並びは描かず、見出し「一覧」と、その中身（名前「一覧」のまとまり）。「詳細」は、下の段のまとまり', () => {
    render(<Harness />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    expect(within(panel).queryByRole('tablist')).not.toBeInTheDocument()
    expect(within(panel).queryByRole('tab')).not.toBeInTheDocument()
    expect(within(panel).queryByRole('tabpanel')).not.toBeInTheDocument()
    const heading = within(panel).getByRole('heading', { name: '一覧', level: 2 })
    expect(heading.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const upper = within(panel).getByRole('region', { name: '一覧' })
    expect(upper).toContainElement(listField())
    expect(listField()).toBeVisible()
    // 詳細は、名前の付いた section
    expect(within(detail()).getByRole('textbox', { name: '詳細の欄' })).toBeVisible()
    expect(detail().tagName).toBe('SECTION')
  })

  test('並び（DOM＝Tab の順）は、見出し → 上の段（side-panel-upper）→ 上下の境目 → 下の段（side-panel-detail）→ たたむボタン → 幅の境目（widthHandle）', () => {
    render(<Harness widthHandle={<div role="separator" aria-label="幅のにせもの" />} />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    const upper = panel.querySelector('.side-panel-upper') as HTMLElement
    const lower = panel.querySelector('.side-panel-detail') as HTMLElement
    expect(upper).toContainElement(listField())
    expect(lower).toBe(detail())
    const order = [
      screen.getByRole('heading', { name: '一覧' }),
      upper,
      screen.getByRole('separator', { name: '一覧と詳細の境目' }),
      lower,
      screen.getByRole('button', { name: 'パネルをたたむ' }),
      within(panel).getByRole('separator', { name: '幅のにせもの' }),
    ]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  test('たたむと、上の段も下の段も見出しも描かれない。開くと戻る（入力も残る）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox', { name: '詳細の欄' }), 'あ')
    await user.type(listField(), 'い')
    await user.click(screen.getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('heading', { name: '一覧' })).not.toBeInTheDocument()
    expect(listField()).not.toBeVisible()
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '詳細の欄' })).not.toBeInTheDocument()
    const opener = screen.getByRole('button', { name: 'パネルを開く' })
    expect(opener).toHaveAttribute('aria-expanded', 'false')
    await user.click(opener)
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toHaveValue('あ')
    expect(listField()).toHaveValue('い')
    expect(screen.getByRole('button', { name: 'パネルをたたむ' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('横に置く形', () => {
    render(<Harness />)
    expect(screen.getByRole('complementary', { name: 'パネル' })).not.toHaveClass('side-panel-sheet')
  })

  test('「パネルをたたむ」も、たたんだ後の「パネルを開く」も、アイコンだけ（見える文字は無く、名前と title はある）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const closer = screen.getByRole('button', { name: 'パネルをたたむ' })
    expect(closer).toHaveAttribute('title', 'パネルをたたむ')
    expect(closer.textContent).toBe('')
    await user.click(closer)
    const opener = screen.getByRole('button', { name: 'パネルを開く' })
    expect(opener).toHaveAttribute('title', 'パネルを開く')
    expect(opener.textContent).toBe('')
    expect(opener.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  test('下の段のいちばん上に、見出し「詳細」（何も選んでいなくても）。下の段は、その見出しで名前が付く', () => {
    render(<Harness />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    const heading = within(panel).getByRole('heading', { name: '詳細', level: 2 })
    expect(heading).toHaveClass('side-panel-heading')
    expect(heading.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const lower = panel.querySelector('.side-panel-detail') as HTMLElement
    expect(lower.firstElementChild).toBe(heading)
    expect(lower).toHaveAttribute('aria-labelledby', heading.id)
    expect(lower).not.toHaveAttribute('aria-label')
    expect(detail()).toBe(lower)
  })

  test('狭い幅で選んだ「詳細」のタブは、広い幅では見出しに影響しない（上の段は「一覧」の中身）', () => {
    render(<Harness initialTab="selection" />)
    expect(screen.getByRole('heading', { name: '一覧' })).toBeInTheDocument()
    expect(listField()).toBeVisible()
  })
})

describe('SidePanel（上下の境目）', () => {
  beforeEach(() => {
    stubWidth(1280)
    localStorage.clear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  const panel = () => screen.getByRole('complementary', { name: 'パネル' })
  const splitter = () => screen.getByRole('separator', { name: '一覧と詳細の境目' })
  // 上の段と下の段の高さ（jsdom は高さを測らないので、上の段＋下の段で 400 px とする）
  function stubHeights() {
    for (const el of [panel().querySelector('.side-panel-upper'), panel().querySelector('.side-panel-detail')] as HTMLElement[]) {
      Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 200 })
    }
  }

  test('最初は、上の段が 5 割（--panel-split）。境目は横向きで、百分率を伝える', () => {
    render(<Harness />)
    expect(panel().style.getPropertyValue('--panel-split')).toBe('0.5')
    expect(splitter()).toHaveAttribute('aria-orientation', 'horizontal')
    expect(splitter()).toHaveAttribute('aria-valuenow', '50')
    expect(splitter()).toHaveAttribute('aria-valuemin', '20')
    expect(splitter()).toHaveAttribute('aria-valuemax', '80')
  })

  test('cx.panel.split=0.3 なら、上の段が 3 割', () => {
    localStorage.setItem('cx.panel.split', '0.3')
    render(<Harness />)
    expect(panel().style.getPropertyValue('--panel-split')).toBe('0.3')
    expect(splitter()).toHaveAttribute('aria-valuenow', '30')
  })

  test.each(['0.1', '0.9', 'abc'])('cx.panel.split=%s（範囲の外・読めない）は、5 割', (raw) => {
    localStorage.setItem('cx.panel.split', raw)
    render(<Harness />)
    expect(panel().style.getPropertyValue('--panel-split')).toBe('0.5')
  })

  test('引くと分け方が変わり、覚える。↓ で 16 px 分ずつ。2 回続けて押すと 5 割に戻り、キーを消す', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    stubHeights()
    fireEvent.pointerDown(splitter(), { clientX: 0, clientY: 200, pointerId: 1, button: 0 })
    fireEvent.pointerMove(splitter(), { clientX: 0, clientY: 120, pointerId: 1 })
    fireEvent.pointerUp(splitter(), { clientX: 0, clientY: 120, pointerId: 1 })
    expect(Number(panel().style.getPropertyValue('--panel-split'))).toBeCloseTo(0.3)
    expect(Number(localStorage.getItem('cx.panel.split'))).toBeCloseTo(0.3)
    splitter().focus()
    await user.keyboard('{ArrowDown}')
    expect(Number(panel().style.getPropertyValue('--panel-split'))).toBeCloseTo(0.34)
    await user.dblClick(splitter())
    expect(panel().style.getPropertyValue('--panel-split')).toBe('0.5')
    expect(localStorage.getItem('cx.panel.split')).toBeNull()
  })

  test('たたんでいるときは、境目を描かない', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })

  test('狭い画面では、境目を描かない（渡された幅の境目も描かない）', async () => {
    vi.unstubAllGlobals()
    stubWidth(767)
    const user = userEvent.setup()
    render(<Harness initialOpen={false} widthHandle={<div role="separator" aria-label="幅のにせもの" />} />)
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })
})

describe('SidePanel（狭い画面）', () => {
  beforeEach(() => stubWidth(767))
  afterEach(() => vi.unstubAllGlobals())

  test('下から引き出す形。タブは「一覧」「詳細」の 2 つ。閉じていてもタブの帯は見え、タブを押すと開く。開いているタブをもう一度押すと閉じる', async () => {
    const user = userEvent.setup()
    render(<Harness initialOpen={false} />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    expect(panel).toHaveClass('side-panel-sheet')
    expect(within(panel).getAllByRole('tab').map((t) => t.textContent)).toEqual(['一覧', '詳細'])
    // アイコンの形：一覧は List、詳細は Info
    expect(within(panel).getAllByRole('tab').map((t) => t.querySelector('svg')?.getAttribute('class'))).toEqual([
      expect.stringContaining('lucide-list'),
      expect.stringContaining('lucide-info'),
    ])
    // 狭い幅は、見出しではなくタブ
    expect(screen.queryByRole('heading', { name: '一覧' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '一覧' }))
    expect(screen.getByRole('tabpanel', { name: '一覧' })).toContainElement(listField())
    expect(screen.getByRole('button', { name: 'パネルをたたむ' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.getByRole('tabpanel', { name: '詳細' })).toContainElement(screen.getByRole('textbox', { name: '詳細の欄' }))
    expect(listField()).not.toBeVisible()
    // 狭い幅の「詳細」は、タブの中身（名前の付いたまとまりは、別に作らない）
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '詳細' })).toHaveAttribute('aria-selected', 'true')
  })

  test('狭い幅では、見出し「詳細」の帯を出さない', async () => {
    const user = userEvent.setup()
    render(<Harness initialOpen={false} />)
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.getByRole('tabpanel', { name: '詳細' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: '詳細' })).not.toBeInTheDocument()
  })

  test('矢印キーで、タブを移る（端で回る。Home と End）。選ばれていないタブは Tab で止まらない', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const tab = (name: string) => screen.getByRole('tab', { name })
    tab('一覧').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('詳細')).toHaveFocus()
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowRight}')
    expect(tab('一覧')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('詳細')).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab('一覧')).toHaveFocus()
    await user.keyboard('{End}')
    expect(tab('詳細')).toHaveFocus()
    expect(tab('一覧')).toHaveAttribute('tabindex', '-1')
    expect(tab('詳細')).toHaveAttribute('tabindex', '0')
  })

  test('タブを替えて戻っても、一覧と詳細の入力が残る', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(listField(), '一覧の書きかけ')
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    await user.type(screen.getByRole('textbox', { name: '詳細の欄' }), '書きかけ')
    await user.click(screen.getByRole('tab', { name: '一覧' }))
    expect(listField()).toHaveValue('一覧の書きかけ')
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toHaveValue('書きかけ')
  })
})
