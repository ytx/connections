import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { connectionOf, graphOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { DiagramProps } from './Diagram'
import Editor from './Editor'
import { toDiagram } from './model'
import { usePanel } from '../workspace/usePanel'
import type { Graph } from '../types'
import { JOINED_KEPT_TEXT } from './useDiagramActions'

// 図はにせもの。箱を選ぶ、線を引く、を押しボタンで起こす
vi.mock('./Diagram', () => ({
  default: ({ lines, onSelectionChange, onConnect, onPick, viewRef, selection, show, connectable }: DiagramProps) => {
    viewRef.current = { center: () => ({ x: 0, y: 0 }), rects: () => [] }
    return (
      <div role="region" aria-label="結線図">
        <p>{`選択 ${selection ? JSON.stringify(selection) : 'なし'}`}</p>
        <p>{`見せる ${show ? `${show.ids.join(',')} #${show.seq}` : 'なし'}`}</p>
        <p>{`線 ${lines.map((l) => l.key).join(',') || 'なし'}`}</p>
        <p>{connectable ? '引ける' : '引けない'}</p>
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
// PC の HDMI 出力 − モニターの HDMI 入力を、直接つないだ後の graph（結線 9。線 c9）
const joinedGraph = graphOf({ connections: [connectionOf({ id: 9 })] })

type Handlers = Record<string, (body: unknown) => Response | Promise<Response>>

// after：取り直し（refresh）の後の graph。渡さなければ、取り直しても変わらない
function renderEditor(handlers: Handlers = {}, after: Graph = graph) {
  const calls = stubApi({
    'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
    ...handlers,
  })
  // 左のパネルの開閉とタブは、ページが持つ（図を切り替えても変えない）
  function Page() {
    const panel = usePanel()
    const [g, setG] = useState(graph)
    const { boxes, lines, stubs } = toDiagram(g, 1)
    return (
      <Editor
        graph={g}
        diagram={g.diagrams[0]}
        boxes={boxes}
        lines={lines}
        stubs={stubs}
        only={null}
        onMove={vi.fn()}
        refresh={() => setG(after)}
        recheck={vi.fn()}
        panel={panel}
      />
    )
  }
  const r = renderWithProviders(<Page />, { route: '/places/1/diagrams/1', me: signedIn })
  const sent = (key: string) => calls.filter((c) => c.key === key)
  return { ...r, calls, sent }
}

const connected = () => json({ connections: [connectionOf({ id: 9 })], item: null, definition: null }, 201)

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

  test('端子から端子へ引くと、選ぶ画面を出さずに、auto の要求を 1 回送る。位置は両端の箱の中ほど。図の枠には何も差し込まれない', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected })
    await r.user.click(tab('足す'))
    // 図の枠の HTML（にせものの図が出す「見せる」「線」の行は、変わるので除く）
    const frameHtml = () => (frame().parentElement?.parentElement?.innerHTML ?? '').replace(/見せる [^<]*/, '').replace(/線 [^<]*/, '')
    const before = frameHtml()
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    await waitFor(() => expect(r.sent('POST /api/places/1/connections')).toHaveLength(1))
    // PC（0, 0）とモニター（300, 0）の中ほど
    expect(r.sent('POST /api/places/1/connections')[0].body).toEqual({
      diagram_id: 1,
      a: { item_id: 1, port_id: 11 },
      b: { item_id: 2, port_id: 21 },
      via: { auto: true, x: 150, y: 0 },
    })
    expect(screen.queryByRole('region', { name: 'つなぎ方を選ぶ' })).not.toBeInTheDocument()
    expect(within(panel()).queryByRole('button', { name: '直接つなぐ' })).not.toBeInTheDocument()
    expect(frameHtml()).toBe(before)
  })

  test('送っている間は引けない。もう一度引いても、2 回目は送らない', async () => {
    let answer: (r: Response) => void = () => {}
    const r = renderEditor({ 'POST /api/places/1/connections': () => new Promise<Response>((resolve) => (answer = resolve)) })
    const draw = screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' })
    expect(screen.getByText('引ける')).toBeInTheDocument()
    await r.user.click(draw)
    await waitFor(() => expect(screen.getByText('引けない')).toBeInTheDocument())
    await r.user.click(draw)
    expect(r.sent('POST /api/places/1/connections')).toHaveLength(1)
    answer(connected())
    await waitFor(() => expect(screen.getByText('引ける')).toBeInTheDocument())
    expect(r.sent('POST /api/places/1/connections')).toHaveLength(1)
  })

  test('つないで取り直すと、つないだ線が選ばれ、「選択」のタブに、その線の内容が出る', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    await r.user.click(tab('一覧'))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: '直接の線' })).toBeVisible()
    expect(within(selected).getByRole('button', { name: 'ケーブルをはさむ' })).toBeVisible()
    // 両端の箱を見せるよう頼む
    expect(screen.getByText(/^見せる 1,2 #/)).toBeInTheDocument()
  })

  test('狭い画面でパネルを閉じていても、つないだ線が選ばれると、パネルが開く', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    expect(within(panel()).getByRole('button', { name: 'パネルを開く' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
    expect(within(panel()).getByRole('button', { name: 'パネルをたたむ' })).toBeInTheDocument()
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(within(panel()).getByRole('heading', { name: '直接の線' })).toBeVisible()
  })

  test('失敗（422 の文）は、知らせの場所に出る。図と選択は元のまま', async () => {
    const text = '合う汎用のケーブルがありません。線を引かずに、自分のケーブルを置いてからつないでください'
    const r = renderEditor({ 'POST /api/places/1/connections': () => failure(422, 'VALIDATION', { b: text }) })
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByRole('alert')).toHaveTextContent(text)
    expect(screen.getByText('線 なし')).toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    expect(within(panel()).getByRole('heading', { name: '機器: メーカー PC-1 パソコン' })).toBeVisible()
  })

  test('失敗（409）も、知らせの場所に出る', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': () => failure(409, 'PORT_TAKEN') })
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByRole('alert')).toHaveTextContent('そのポートは、すでにつながっています')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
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

  test('「選択」で名前を書きかけのまま、別の端子どうしをつなぐと、つなぐが、選択は変えない。書きかけは残り、そのことを知らせる', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '名前' }), '書きかけ')
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByText(JOINED_KEPT_TEXT)).toBeInTheDocument()
    expect(screen.getByText('線 c9')).toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    expect(within(panel()).getByRole('textbox', { name: '名前' })).toHaveValue('書きかけ')
  })

  test('書きかけを元に戻してあれば（いまの値と同じ）、つないだ線を選ぶ', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    const name = within(panel()).getByRole('textbox', { name: '名前' })
    await r.user.type(name, 'あ')
    await r.user.clear(name)
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
    expect(screen.queryByText(JOINED_KEPT_TEXT)).not.toBeInTheDocument()
  })

  test('書きかけのまま、ほかのものを選び直すと、書きかけは無くなったと見る（次につないだ線を選ぶ）', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '名前' }), '書きかけ')
    await r.user.click(within(panel()).getByRole('button', { name: '選ぶのをやめる' }))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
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

  test('選んだ箱を、図に見せるよう頼む', async () => {
    const r = renderEditor()
    expect(screen.getByText('見せる なし')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(screen.getByText(/^見せる 1 #/)).toBeInTheDocument()
  })
})
