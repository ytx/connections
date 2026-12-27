import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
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
  { id: 'list', label: '一覧', content: <p>一覧の中身</p> },
  { id: 'add', label: '足す', content: <p>足すの中身</p> },
  { id: 'selection', label: '詳細', content: <Field label="詳細の欄" /> },
]

function Harness({ initialOpen = true, initialTab = 'list' }: { initialOpen?: boolean; initialTab?: PanelTabId }) {
  const [tab, setTab] = useState<PanelTabId>(initialTab)
  const [upper, setUpper] = useState<'list' | 'add'>('list')
  const [open, setOpen] = useState(initialOpen)
  return <SidePanel tabs={tabs} tab={tab} onTab={setTab} upper={upper} onUpper={setUpper} open={open} onOpenChange={setOpen} />
}

const detail = () => screen.getByRole('region', { name: '詳細' })

describe('SidePanel（広い画面）', () => {
  beforeEach(() => stubWidth(1280))
  afterEach(() => vi.unstubAllGlobals())

  test('パネル（complementary）に、タブの並び（「一覧」「足す」の 2 つ）。上の段は選ばれたタブの中身だけ。「詳細」は、下の段のまとまり（region）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    const list = within(panel).getByRole('tablist')
    expect(within(list).getAllByRole('tab').map((t) => t.textContent)).toEqual(['一覧', '足す'])
    expect(within(list).getByRole('tab', { name: '一覧' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: '一覧' })).toBeInTheDocument()
    expect(screen.getByText('一覧の中身')).toBeVisible()
    expect(screen.queryByText('足すの中身')).not.toBeInTheDocument()
    // 詳細は、タブではない（tabpanel ではなく、名前の付いた section）
    expect(within(detail()).getByRole('textbox', { name: '詳細の欄' })).toBeVisible()
    expect(detail().tagName).toBe('SECTION')
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    await user.click(within(list).getByRole('tab', { name: '足す' }))
    expect(screen.getByText('足すの中身')).toBeVisible()
    expect(screen.getByText('一覧の中身')).not.toBeVisible()
    // どちらのタブでも、詳細は出たまま
    expect(within(detail()).getByRole('textbox', { name: '詳細の欄' })).toBeVisible()
  })

  test('並び（DOM＝Tab の順）は、タブの並び → 上の段（side-panel-upper）→ 下の段（side-panel-detail）→ たたむボタン', () => {
    render(<Harness />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    const upper = panel.querySelector('.side-panel-upper') as HTMLElement
    const lower = panel.querySelector('.side-panel-detail') as HTMLElement
    expect(upper).toContainElement(screen.getByText('一覧の中身'))
    expect(lower).toBe(detail())
    const order = [screen.getByRole('tablist'), upper, lower, screen.getByRole('button', { name: 'パネルをたたむ' })]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  test('矢印キーで、上の段のタブを移る（端で回る。Home と End）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const tab = (name: string) => screen.getByRole('tab', { name })
    tab('一覧').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('足す')).toHaveFocus()
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('足すの中身')).toBeVisible()
    await user.keyboard('{ArrowRight}')
    expect(tab('一覧')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('足す')).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab('一覧')).toHaveFocus()
    await user.keyboard('{End}')
    expect(tab('足す')).toHaveFocus()
    // 選ばれていないタブは Tab で止まらない（tabIndex -1）
    expect(tab('一覧')).toHaveAttribute('tabindex', '-1')
    expect(tab('足す')).toHaveAttribute('tabindex', '0')
  })

  test('上の段のタブを替えて戻っても、詳細の入力が残る', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox', { name: '詳細の欄' }), '書きかけ')
    await user.click(screen.getByRole('tab', { name: '足す' }))
    await user.click(screen.getByRole('tab', { name: '一覧' }))
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toHaveValue('書きかけ')
  })

  test('たたむと、上の段も下の段もタブも描かれない。開くと戻る（入力も残る）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox', { name: '詳細の欄' }), 'あ')
    await user.click(screen.getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.getByText('一覧の中身')).not.toBeVisible()
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '詳細の欄' })).not.toBeInTheDocument()
    const opener = screen.getByRole('button', { name: 'パネルを開く' })
    expect(opener).toHaveAttribute('aria-expanded', 'false')
    await user.click(opener)
    expect(screen.getByRole('textbox', { name: '詳細の欄' })).toHaveValue('あ')
    expect(screen.getByRole('button', { name: 'パネルをたたむ' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('横に置く形', () => {
    render(<Harness />)
    expect(screen.getByRole('complementary', { name: 'パネル' })).not.toHaveClass('side-panel-sheet')
  })

  test('タブは、アイコン（読み上げない）と文字。「パネルをたたむ」はアイコンだけ（title つき）、たたんだ後の「パネルを開く」は、アイコンと文字', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
      expect(tab.textContent).not.toBe('')
    }
    const closer = screen.getByRole('button', { name: 'パネルをたたむ' })
    expect(closer).toHaveAttribute('title', 'パネルをたたむ')
    expect(closer.textContent).toBe('')
    await user.click(closer)
    const opener = screen.getByRole('button', { name: 'パネルを開く' })
    expect(opener).toHaveTextContent('パネルを開く')
    expect(opener.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('SidePanel（狭い画面）', () => {
  beforeEach(() => stubWidth(767))
  afterEach(() => vi.unstubAllGlobals())

  test('下から引き出す形。タブは「一覧」「足す」「詳細」の 3 つ。閉じていてもタブの帯は見え、タブを押すと開く。開いているタブをもう一度押すと閉じる', async () => {
    const user = userEvent.setup()
    render(<Harness initialOpen={false} />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    expect(panel).toHaveClass('side-panel-sheet')
    expect(within(panel).getAllByRole('tab').map((t) => t.textContent)).toEqual(['一覧', '足す', '詳細'])
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '一覧' }))
    expect(screen.getByText('一覧の中身')).toBeVisible()
    expect(screen.getByRole('button', { name: 'パネルをたたむ' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.getByRole('tabpanel', { name: '詳細' })).toContainElement(screen.getByRole('textbox', { name: '詳細の欄' }))
    expect(screen.getByText('一覧の中身')).not.toBeVisible()
    // 狭い幅の「詳細」は、タブの中身（名前の付いたまとまりは、別に作らない）
    expect(screen.queryByRole('region', { name: '詳細' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '詳細' }))
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '詳細' })).toHaveAttribute('aria-selected', 'true')
  })
})
