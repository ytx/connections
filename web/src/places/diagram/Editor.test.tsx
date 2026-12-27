import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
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
        <button type="button" onClick={() => onConnect({ item_id: 1, port_id: 12 }, { item_id: 2, port_id: 22 })}>
          PC の LAN からモニターの USB-C へ引く
        </button>
        <button type="button" onClick={() => onSelectionChange({ type: 'line', key: 'k4' })}>
          ケーブルの線を選ぶ
        </button>
      </div>
    )
  },
}))

const graph = graphOf()
// PC の HDMI 出力 − モニターの HDMI 入力を、直接つないだ後の graph（結線 9。線 c9）
const joinedGraph = graphOf({ connections: [connectionOf({ id: 9 })] })

type Handlers = Record<string, (body: unknown) => Response | Promise<Response>>

// after：取り直し（refresh）の後の graph。渡さなければ、取り直しても変わらない。
// start：はじめの graph。deferred なら、取り直しは「取り直しを届ける」を押すまで届かない
function renderEditor(handlers: Handlers = {}, after: Graph = graph, { start = graph, deferred = false }: { start?: Graph; deferred?: boolean } = {}) {
  const calls = stubApi({
    'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
    ...handlers,
  })
  // 左のパネルの開閉とタブは、ページが持つ（図を切り替えても変えない）
  function Page() {
    const panel = usePanel()
    const [g, setG] = useState(start)
    const [asked, setAsked] = useState(false)
    const { boxes, lines, stubs } = toDiagram(g, 1)
    return (
      <>
      {deferred && (
        <button type="button" disabled={!asked} onClick={() => setG(after)}>
          取り直しを届ける
        </button>
      )}
      <Editor
        graph={g}
        diagram={g.diagrams[0]}
        boxes={boxes}
        lines={lines}
        stubs={stubs}
        only={null}
        onMove={vi.fn()}
        refresh={() => (deferred ? setAsked(true) : setG(after))}
        recheck={vi.fn()}
        panel={panel}
      />
      </>
    )
  }
  const r = renderWithProviders(<Page />, { route: '/places/1/diagrams/1', me: signedIn })
  const sent = (key: string) => calls.filter((c) => c.key === key)
  return { ...r, calls, sent }
}

const connected = () => json({ connections: [connectionOf({ id: 9 })], item: null, definition: null }, 201)

// ケーブルの線（PC の HDMI 出力 − ケーブル 4 − モニターの HDMI 入力。線 k4）がある graph と、
// そこへ PC の LAN − モニターの USB-C を直接つないだ後（結線 9。線 c9）
const cableGraph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 4, definition_id: 3 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
  ],
})
const lanAdded = connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } })
const cableJoined = { ...cableGraph, connections: [...cableGraph.connections, lanAdded] }
const lanConnected = () => json({ connections: [lanAdded], item: null, definition: null }, 201)

const panel = () => screen.getByRole('complementary', { name: 'パネル' })
const frame = () => screen.getByRole('region', { name: '結線図' })
// タブは 1 組だけ。広い幅ではパネルの上、狭い幅では下の帯にある
const tab = (name: string) => within(screen.getByRole('tablist', { name: 'パネルのタブ' })).getByRole('tab', { name })
// 広い幅の、パネルの下の段（詳細）
const detail = () => within(panel()).getByRole('region', { name: '詳細' })

describe('Editor（結線図の、左のパネル）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('広い幅：上の段のタブは「一覧」「足す」（はじめは「一覧」）。何も選んでいないとき、下の段（詳細）は空（案内の文は読み上げだけ。図の名前も出さない）', () => {
    renderEditor()
    expect(within(screen.getByRole('tablist', { name: 'パネルのタブ' })).getAllByRole('tab').map((t) => t.textContent)).toEqual(['一覧', '足す'])
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    expect(within(detail()).queryByRole('heading')).not.toBeInTheDocument()
    expect(within(detail()).queryByText('全体')).not.toBeInTheDocument()
    expect(within(detail()).getByText('図の中の箱か線を選んでください')).toHaveClass('visually-hidden')
    // 読み上げだけの文のほかに、文字は無い
    expect(detail().textContent).toBe('図の中の箱か線を選んでください')
  })

  test('図の箱を選ぶと、下の段（詳細）に実物のフォームが出る。上の段のタブは変わらない', async () => {
    const r = renderEditor()
    await r.user.click(tab('足す'))
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    const selected = within(detail()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: '機器 メーカー PC-1 パソコン' })).toBeVisible()
    expect(within(selected).getByRole('textbox', { name: '名前' })).toBeVisible()
  })

  test('たたんであっても、選ぶと開く', async () => {
    localStorage.setItem('cx.panel', 'closed')
    const r = renderEditor()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    expect(within(detail()).getByRole('region', { name: '選んだもの' })).toBeVisible()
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

  test('つないで取り直すと、つないだ線が選ばれ、詳細に、その線の内容が出る', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    await r.user.click(tab('一覧'))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    const selected = within(detail()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: '直接の線' })).toBeVisible()
    expect(within(selected).getByRole('button', { name: 'ケーブルをはさむ' })).toBeVisible()
    // 両端の箱を見せるよう頼む
    expect(screen.getByText(/^見せる 1,2 #/)).toBeInTheDocument()
  })

  test('狭い画面でパネルを閉じていても、つないだ線が選ばれると、パネルが開く', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph)
    // 閉じている：中身は無く、下の帯の「詳細」は aria-expanded="false"
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(tab('詳細')).toHaveAttribute('aria-expanded', 'false')
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
    expect(within(panel()).getByRole('button', { name: 'パネルをたたむ' })).toBeInTheDocument()
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    expect(tab('詳細')).toHaveAttribute('aria-expanded', 'true')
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
    expect(within(panel()).getByRole('heading', { name: '機器 メーカー PC-1 パソコン' })).toBeVisible()
  })

  test('失敗（409）も、知らせの場所に出る', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': () => failure(409, 'PORT_TAKEN') })
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByRole('alert')).toHaveTextContent('そのポートは、すでにつながっています')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('「一覧」に文字の一覧。広い画面で行の名前を押すと、詳細に出て、焦点は行のボタンに残る（上の段は「一覧」のまま）', async () => {
    const r = renderEditor()
    await r.user.click(tab('一覧'))
    expect(within(panel()).getByRole('heading', { name: '実物と結線' })).toBeVisible()
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    const monitor = within(rows[1]).getByRole('button', { name: '機器 メーカー MON-27 モニター' })
    await r.user.click(monitor)
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    expect(within(detail()).getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(monitor).toHaveFocus()
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
  })

  test('一覧で、選んでいる行に aria-current="true"。もう一度押しても、選んだまま', async () => {
    const r = renderEditor()
    await r.user.click(tab('一覧'))
    const rows = () => within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    const monitor = () => within(rows()[1]).getByRole('button', { name: '機器 メーカー MON-27 モニター' })
    expect(monitor()).not.toHaveAttribute('aria-current')
    await r.user.click(monitor())
    expect(monitor()).toHaveAttribute('aria-current', 'true')
    await r.user.click(monitor())
    expect(monitor()).toHaveAttribute('aria-current', 'true')
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
    // 図で選ぶと、一覧の印も移る
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(monitor()).not.toHaveAttribute('aria-current')
    expect(within(rows()[0]).getByRole('button', { name: '機器 メーカー PC-1 パソコン' })).toHaveAttribute('aria-current', 'true')
  })

  test('狭い画面：一覧で名前を押すと、「詳細」のタブに切り替わる', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const r = renderEditor()
    await r.user.click(tab('一覧'))
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    await r.user.click(within(rows[1]).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toHaveFocus()
  })

  test('詳細に書きかけがあるまま、一覧で別の行を選ぶと、詳細は新しい行の内容に替わる', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(detail()).getByRole('textbox', { name: '名前' }), '書きかけ')
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    await r.user.click(within(rows[1]).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    expect(within(detail()).getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(within(rows[1]).getByRole('button', { name: '機器 メーカー MON-27 モニター' })).toHaveFocus()
    expect(within(detail()).getByRole('textbox', { name: '名前' })).not.toHaveValue('書きかけ')
  })

  test('詳細の「つながり」の行を押すと、その線を選ぶ。押した行は無くなるので、焦点は選んだ線の見出しへ', async () => {
    const r = renderEditor({}, cableGraph, { start: cableGraph })
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    const links = within(detail()).getByRole('region', { name: 'つながり' })
    await r.user.click(within(links).getByRole('button', { name: 'HDMI 出力のつながりを選ぶ: メーカー MON-27 モニター' }))
    expect(screen.getByText('選択 {"type":"line","key":"k4"}')).toBeInTheDocument()
    expect(within(detail()).getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toHaveFocus()
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
  })

  test('「選ぶのをやめる」→ 詳細は空になり、フォーカスは詳細の読み上げの文へ', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(within(panel()).getByRole('button', { name: '選ぶのをやめる' }))
    expect(within(detail()).getByText('図の中の箱か線を選んでください').closest('p')).toHaveFocus()
    // 焦点の置き場は、目に見えない 1 px の文ではなく、詳細の高さいっぱいの段落（焦点の輪が見えるように）
    const target = document.activeElement as HTMLElement
    expect(target).toHaveClass('panel-empty-target')
    expect(target).not.toHaveClass('visually-hidden')
    expect(within(target).getByText('図の中の箱か線を選んでください')).toHaveClass('visually-hidden')
    expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
  })

  test('「足す」に、「定義から置く」（開いている）、「探して取り込む」（閉じている）、「この図に無い実物」が、この順', async () => {
    const r = renderEditor()
    await r.user.click(tab('足す'))
    const regions = within(screen.getByRole('tabpanel', { name: '足す' })).getAllByRole('region')
    expect(regions.map((el) => el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent)).toEqual([
      '定義から置く',
      '探して取り込む',
      'この図に無い実物',
    ])
    const mine = within(panel()).getByRole('region', { name: '定義から置く' })
    expect(within(mine).getByRole('button', { name: '定義から置く' })).toHaveAttribute('aria-expanded', 'true')
    expect(await within(mine).findByRole('button', { name: 'メーカー PC-1 パソコンを置く' })).toBeVisible()
    const catalog = within(panel()).getByRole('region', { name: '探して取り込む' })
    expect(within(catalog).getByRole('button', { name: '探して取り込む' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(catalog).queryByRole('searchbox')).not.toBeInTheDocument()
  })

  test('入力の途中でタブを替えて戻っても、入力と節の開け閉めが残る（実物の名前、足すの絞り込みの言葉、探す言葉）', async () => {
    const r = renderEditor({ 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }) })
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '名前' }), '書斎の PC')
    await r.user.click(tab('足す'))
    await r.user.type(await within(panel()).findByRole('searchbox', { name: '定義を語で絞る' }), '予備')
    await r.user.click(within(panel()).getByRole('button', { name: '探して取り込む' }))
    await r.user.type(within(panel()).getByRole('searchbox', { name: '探す言葉' }), 'ハブ')
    await r.user.click(within(panel()).getByRole('button', { name: '定義から置く' }))
    await r.user.click(tab('一覧'))
    expect(within(detail()).getByRole('textbox', { name: '名前' })).toHaveValue('書斎の PC')
    await r.user.click(tab('足す'))
    await waitFor(() => expect(within(panel()).getByRole('searchbox', { name: '探す言葉' })).toHaveValue('ハブ'))
    expect(within(panel()).getByRole('button', { name: '定義から置く' })).toHaveAttribute('aria-expanded', 'false')
    expect(within(panel()).getByRole('button', { name: '探して取り込む' })).toHaveAttribute('aria-expanded', 'true')
    await r.user.click(within(panel()).getByRole('button', { name: '定義から置く' }))
    expect(within(panel()).getByRole('searchbox', { name: '定義を語で絞る' })).toHaveValue('予備')
  })

  test('「詳細」で名前を書きかけのまま、別の端子どうしをつなぐと、つなぐが、選択は変えない。書きかけは残り、そのことを知らせる', async () => {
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

  test('選んでいる箱を、たたんだ状態から押し直すと、開いて詳細に出る（上の段のタブは変えない）', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(tab('足す'))
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    await r.user.click(within(panel()).getByRole('button', { name: 'パネルをたたむ' }))
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    expect(tab('足す')).toHaveAttribute('aria-selected', 'true')
    expect(within(detail()).getByRole('region', { name: '選んだもの' })).toBeVisible()
  })

  test('ケーブルの線の長さを書きかけのまま、別の端子どうしをつなぐと、入力が残り、選択は元のまま', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': lanConnected }, cableJoined, { start: cableGraph })
    await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '長さ（cm）' }), '300')
    await r.user.click(screen.getByRole('button', { name: 'PC の LAN からモニターの USB-C へ引く' }))
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByText(JOINED_KEPT_TEXT)).toBeInTheDocument()
    expect(screen.getByText('線 k4,c9')).toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"line","key":"k4"}')).toBeInTheDocument()
    expect(within(panel()).getByRole('textbox', { name: '長さ（cm）' })).toHaveValue('300')
  })

  test('長さを保存できた後につなぐと、つないだ線を選ぶ', async () => {
    const r = renderEditor(
      {
        'POST /api/places/1/connections': lanConnected,
        'PUT /api/items/4': () => json({ item: itemOf({ id: 4, definition_id: 3, cable_length_cm: 300 }) }),
      },
      cableJoined,
      { start: cableGraph, deferred: true },
    )
    await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '長さ（cm）' }), '300')
    await r.user.click(within(panel()).getByRole('button', { name: '保存する' }))
    expect(await within(panel()).findByText('保存しました')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC の LAN からモニターの USB-C へ引く' }))
    await waitFor(() => expect(r.sent('POST /api/places/1/connections')).toHaveLength(1))
    await r.user.click(screen.getByRole('button', { name: '取り直しを届ける' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
  })

  test('つないだ後、取り直しが届く前に別の箱を選ぶと、取り直しの後も、その箱が選ばれたまま', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph, { deferred: true })
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '取り直しを届ける' })).toBeEnabled())
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: '取り直しを届ける' }))
    expect(await screen.findByText('線 c9')).toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
  })

  test('つないだ後、取り直しが届く前に「選ぶのをやめる」と、取り直しの後も、線を選ばない', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph, { deferred: true })
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '取り直しを届ける' })).toBeEnabled())
    await r.user.click(within(panel()).getByRole('button', { name: '選ぶのをやめる' }))
    await r.user.click(screen.getByRole('button', { name: '取り直しを届ける' }))
    expect(await screen.findByText('線 c9')).toBeInTheDocument()
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('つないだ後、取り直しが届く前に別のタブを開くと、取り直しの後も、線を選ばない（タブも変えない）', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph, { deferred: true })
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '取り直しを届ける' })).toBeEnabled())
    await r.user.click(tab('一覧'))
    await r.user.click(screen.getByRole('button', { name: '取り直しを届ける' }))
    expect(await screen.findByText('線 c9')).toBeInTheDocument()
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
  })

  test('うまくいった知らせ（ケーブルが入った）と、警告の知らせは、見た目の種類が違う。どちらも status の中', async () => {
    const cable = cableDefinition()
    let warn = false
    const r = renderEditor({
      'POST /api/places/1/connections': () =>
        warn
          ? json({ connections: [connectionOf({ id: 9, warning: 'gender' })], item: null, definition: null }, 201)
          : json(
              {
                connections: [
                  connectionOf({ id: 8, a: { item_id: 1, port_id: 11 }, b: { item_id: 5, port_id: 31 } }),
                  connectionOf({ id: 9, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
                ],
                item: itemOf({ id: 5, definition_id: cable.id }),
                definition: cable,
              },
              201,
            ),
    })
    const group = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    const info = await group.findByText('HDMI ケーブル をはさんでつなぎました')
    expect(info).toHaveClass('diagram-notice-info')
    expect(group.getByRole('status')).not.toHaveClass('diagram-notice-warning')
    expect(group.queryByRole('alert')).not.toBeInTheDocument()
    warn = true
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    const warning = await group.findByText('オスとメスの組み合わせが合っていません。つないだままにできます')
    expect(warning).toHaveClass('diagram-notice-warning')
    expect(group.getByRole('status')).toHaveClass('diagram-notice-warning')
  })

  test('選んだ箱を、図に見せるよう頼む', async () => {
    const r = renderEditor()
    expect(screen.getByText('見せる なし')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(screen.getByText(/^見せる 1 #/)).toBeInTheDocument()
  })
})
