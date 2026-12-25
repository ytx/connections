import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { graphOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { DiagramProps } from './Diagram'
import Editor from './Editor'
import { toDiagram } from './model'
import { usePanel } from '../workspace/usePanel'

// 図はにせもの。箱を選ぶ、線を引く、を押しボタンで起こす
vi.mock('./Diagram', () => ({
  default: ({ onSelectionChange, onConnect, onPick, viewRef, selection, show }: DiagramProps) => {
    viewRef.current = { center: () => ({ x: 0, y: 0 }), rects: () => [] }
    return (
      <div role="region" aria-label="結線図">
        <p>{`選択 ${selection ? JSON.stringify(selection) : 'なし'}`}</p>
        <p>{`見せる ${show ? `${show.ids.join(',')} #${show.seq}` : 'なし'}`}</p>
        <button type="button" onClick={() => onSelectionChange({ type: 'item', itemId: 1 })}>
          PC を選ぶ
        </button>
        <button type="button" onClick={() => onPick?.({ type: 'item', itemId: 1 })}>
          PC を押す
        </button>
        <button type="button" onClick={() => onConnect({ item_id: 1, port_id: 11 }, { item_id: 2, port_id: 21 })}>
          PC の HDMI 出力からモニターの HDMI 入力へ引く
        </button>
      </div>
    )
  },
}))

const graph = graphOf()

function renderEditor() {
  const calls = stubApi({
    'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
  })
  const { boxes, lines, stubs } = toDiagram(graph, 1)
  // 左のパネルの開閉とタブは、ページが持つ（図を切り替えても変えない）
  function Page() {
    const panel = usePanel()
    return (
      <Editor
        graph={graph}
        diagram={graph.diagrams[0]}
        boxes={boxes}
        lines={lines}
        stubs={stubs}
        only={null}
        onMove={vi.fn()}
        refresh={vi.fn()}
        recheck={vi.fn()}
        panel={panel}
      />
    )
  }
  const r = renderWithProviders(<Page />, { route: '/places/1/diagrams/1', me: signedIn })
  return { ...r, calls }
}

const panel = () => screen.getByRole('complementary', { name: 'パネル' })
const frame = () => screen.getByRole('region', { name: '結線図' })
const tab = (name: string) => within(panel()).getByRole('tab', { name })

describe('Editor（結線図の、左のパネル）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('何も選んでいないときの「選択」は「図の中の箱か線を選んでください」', () => {
    renderEditor()
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(within(panel()).getByText('図の中の箱か線を選んでください')).toBeVisible()
  })

  test('図の箱を選ぶと、「選択」のタブに切り替わり、実物のフォームが出る', async () => {
    const r = renderEditor()
    await r.user.click(tab('一覧'))
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: '機器: メーカー PC-1 パソコン' })).toBeVisible()
    expect(within(selected).getByRole('textbox', { name: '名前' })).toBeVisible()
  })

  test('たたんであっても、選ぶと開く', async () => {
    localStorage.setItem('cx.panel', 'closed')
    const r = renderEditor()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(within(panel()).getByRole('region', { name: '選んだもの' })).toBeVisible()
  })

  test('端子から端子へ引くと、「選択」につなぎ方を選ぶ内容。図の枠には何も差し込まれない。やめると、つなぐ前に戻る', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(tab('足す'))
    // 図の枠の HTML（にせものの図が出す「見せる」の行は、頼むたびに変わるので除く）
    const frameHtml = () => (frame().parentElement?.parentElement?.innerHTML ?? '').replace(/見せる [^<]*/, '')
    const before = frameHtml()
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    const choose = within(panel()).getByRole('region', { name: 'つなぎ方を選ぶ' })
    expect(choose).toHaveAccessibleDescription('メーカー PC-1 パソコン の HDMI 出力 と メーカー MON-27 モニター の HDMI 入力')
    expect(within(choose).getByRole('button', { name: '直接つなぐ' })).toHaveFocus()
    expect(within(choose).getByRole('heading', { name: 'ケーブルをはさむ' })).toBeInTheDocument()
    // 図の枠（とその中）は、引く前と同じ
    expect(frameHtml()).toBe(before)
    expect(within(frame()).queryByText('つなぎ方を選ぶ')).not.toBeInTheDocument()
    await r.user.click(within(choose).getByRole('button', { name: 'やめる' }))
    expect(within(panel()).queryByRole('region', { name: 'つなぎ方を選ぶ' })).not.toBeInTheDocument()
    expect(within(panel()).getByRole('region', { name: '選んだもの' })).toBeVisible()
  })

  test('「一覧」に文字の一覧。行の「選ぶ」で「選択」に切り替わり、選んだものの見出しへフォーカス', async () => {
    const r = renderEditor()
    await r.user.click(tab('一覧'))
    expect(within(panel()).getByRole('heading', { name: '実物と結線' })).toBeVisible()
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    await r.user.click(within(rows[1]).getByRole('button', { name: '選ぶ' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { name: '機器: メーカー MON-27 モニター' })).toHaveFocus()
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
  })

  test('「選ぶのをやめる」→「選択」は何も選んでいない内容になり、そこへフォーカス', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(within(panel()).getByRole('button', { name: '選ぶのをやめる' }))
    expect(screen.getByText('図の中の箱か線を選んでください')).toHaveFocus()
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
  })

  test('「足す」に、定義から実物を作るフォーム', async () => {
    const r = renderEditor()
    await r.user.click(tab('足す'))
    expect(await within(panel()).findByRole('radio', { name: '機器 メーカー PC-1 パソコン' })).toBeVisible()
    expect(within(panel()).getByRole('button', { name: '置く' })).toBeVisible()
  })

  test('入力の途中でタブを替えて戻っても、入力が残る（実物の名前、足すの名前）', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '名前' }), '書斎の PC')
    await r.user.click(tab('足す'))
    await r.user.type(await within(panel()).findByRole('textbox', { name: '名前（任意）' }), '予備')
    await r.user.click(tab('一覧'))
    await r.user.click(tab('選択'))
    expect(within(panel()).getByRole('textbox', { name: '名前' })).toHaveValue('書斎の PC')
    await r.user.click(tab('足す'))
    await waitFor(() => expect(within(panel()).getByRole('textbox', { name: '名前（任意）' })).toHaveValue('予備'))
  })

  test('つなぎ方を選んで、やめても、選んだ実物の名前の書きかけが残る', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '名前' }), '書きかけ')
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    // つなぎ方を選ぶ間は、選んだものの欄は見えない
    expect(within(panel()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    await r.user.click(within(panel()).getByRole('button', { name: 'やめる' }))
    expect(within(panel()).getByRole('textbox', { name: '名前' })).toHaveValue('書きかけ')
  })

  test('選んでいる箱を、「一覧」のタブやたたんだ状態から押し直すと、「選択」に切り替わって開く', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(tab('一覧'))
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    await r.user.click(within(panel()).getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(within(panel()).getByRole('region', { name: '選んだもの' })).toBeVisible()
  })

  test('選んだ箱、線の両端、つなぐ両端（引き始めた側が先）を、図に見せるよう頼む', async () => {
    const r = renderEditor()
    expect(screen.getByText('見せる なし')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(screen.getByText(/^見せる 1 #/)).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(screen.getByText(/^見せる 1,2 #/)).toBeInTheDocument()
  })
})
