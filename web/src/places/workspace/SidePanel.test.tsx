import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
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
  { id: 'selection', label: '選択', content: <Field label="選択の欄" /> },
  { id: 'list', label: '一覧', content: <p>一覧の中身</p> },
  { id: 'add', label: '足す', content: <p>足すの中身</p> },
]

function Harness({ initialOpen = true }: { initialOpen?: boolean }) {
  const [tab, setTab] = useState<PanelTabId>('selection')
  const [open, setOpen] = useState(initialOpen)
  return <SidePanel tabs={tabs} tab={tab} onTab={setTab} open={open} onOpenChange={setOpen} />
}

describe('SidePanel', () => {
  test('パネル（complementary）に、タブの並び（tablist）。選ばれたタブの中身だけが描かれる', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    const list = within(panel).getByRole('tablist')
    expect(within(list).getAllByRole('tab').map((t) => t.textContent)).toEqual(['選択', '一覧', '足す'])
    expect(within(list).getByRole('tab', { name: '選択' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: '選択' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '選択の欄' })).toBeVisible()
    expect(screen.queryByText('一覧の中身')).not.toBeInTheDocument()
    await user.click(within(list).getByRole('tab', { name: '一覧' }))
    expect(screen.getByText('一覧の中身')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: '選択の欄' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  })

  test('矢印キーで、タブを移る（端で回る。Home と End）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const tab = (name: string) => screen.getByRole('tab', { name })
    tab('選択').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('一覧')).toHaveFocus()
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('一覧の中身')).toBeVisible()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(tab('選択')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('足す')).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab('選択')).toHaveFocus()
    await user.keyboard('{End}')
    expect(tab('足す')).toHaveFocus()
    // 選ばれていないタブは Tab で止まらない（tabIndex -1）
    expect(tab('選択')).toHaveAttribute('tabindex', '-1')
    expect(tab('足す')).toHaveAttribute('tabindex', '0')
  })

  test('タブを替えて戻っても、入力が残る', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox', { name: '選択の欄' }), '書きかけ')
    await user.click(screen.getByRole('tab', { name: '足す' }))
    await user.click(screen.getByRole('tab', { name: '選択' }))
    expect(screen.getByRole('textbox', { name: '選択の欄' })).toHaveValue('書きかけ')
  })

  test('たたむと、中身もタブも描かれない。開くと戻る（入力も残る）', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByRole('textbox', { name: '選択の欄' }), 'あ')
    await user.click(screen.getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '選択の欄' })).not.toBeInTheDocument()
    const opener = screen.getByRole('button', { name: 'パネルを開く' })
    expect(opener).toHaveAttribute('aria-expanded', 'false')
    await user.click(opener)
    expect(screen.getByRole('textbox', { name: '選択の欄' })).toHaveValue('あ')
    expect(screen.getByRole('button', { name: 'パネルをたたむ' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('幅 1280 では、横に置く形', () => {
    stubWidth(1280)
    render(<Harness />)
    expect(screen.getByRole('complementary', { name: 'パネル' })).not.toHaveClass('side-panel-sheet')
  })

  test('幅 1280：タブは、アイコン（読み上げない）と文字。「パネルをたたむ」はアイコンだけ（title つき）、たたんだ後の「パネルを開く」は、アイコンと文字', async () => {
    stubWidth(1280)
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

  test('幅 767 では、下から引き出す形。閉じていてもタブの帯は見え、タブを押すと開く', async () => {
    stubWidth(767)
    const user = userEvent.setup()
    render(<Harness initialOpen={false} />)
    const panel = screen.getByRole('complementary', { name: 'パネル' })
    expect(panel).toHaveClass('side-panel-sheet')
    expect(within(panel).getByRole('tablist')).toBeInTheDocument()
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '一覧' }))
    expect(screen.getByText('一覧の中身')).toBeVisible()
    expect(screen.getByRole('button', { name: 'パネルをたたむ' })).toBeInTheDocument()
  })
})
