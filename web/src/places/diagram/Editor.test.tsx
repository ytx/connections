import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { DiagramProps } from './Diagram'
import Editor from './Editor'
import { narrow, toDiagram } from './model'
import type { Family } from '../families'
import { usePanel } from '../workspace/usePanel'
import type { Graph } from '../types'
import { JOINED_KEPT_TEXT } from './useDiagramActions'
import { NOT_FOUND_TEXT } from '../outcome'
import { current as placeTarget } from '../../app/placeTarget'

// 図はにせもの。箱を選ぶ、線を引く、を押しボタンで起こす
vi.mock('./Diagram', () => ({
  default: ({ lines, onSelectionChange, onConnect, onReplug, onPick, viewRef, selection, show, connectable }: DiagramProps) => {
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
        <button type="button" onClick={() => onSelectionChange({ type: 'line', key: 'c9' })}>
          直接の線を選ぶ
        </button>
        {/* 選んでいる線の、モニターの側の端を掴んで、モニターの USB-C へ引く */}
        <button
          type="button"
          onClick={() => {
            const line = lines.find((l) => selection?.type === 'line' && l.key === selection.key)
            if (line) onReplug(line, 'to', { item_id: 2, port_id: 22 })
          }}
        >
          線の端をモニターの USB-C へ挿し直す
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
// only：種類で絞る仲間（図の中身は絞り、一覧には、絞る前の中身を渡す。DiagramPage と同じ）
function renderEditor(
  handlers: Handlers = {},
  after: Graph = graph,
  { start = graph, deferred = false, only = null }: { start?: Graph; deferred?: boolean; only?: Family | null } = {},
) {
  const calls = stubApi({
    'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
    ...handlers,
  })
  const recheck = vi.fn()
  // 左のパネルの開閉とタブは、ページが持つ（図を切り替えても変えない）
  function Page() {
    const panel = usePanel()
    const [g, setG] = useState(start)
    const [asked, setAsked] = useState(false)
    const whole = toDiagram(g, 1)
    const { boxes, lines, stubs } = narrow(whole, only)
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
        whole={whole}
        only={only}
        onMove={vi.fn()}
        refresh={() => (deferred ? setAsked(true) : setG(after))}
        recheck={recheck}
        panel={panel}
      />
      </>
    )
  }
  const r = renderWithProviders(<Page />, { route: '/places/1/diagrams/1', me: signedIn })
  const sent = (key: string) => calls.filter((c) => c.key === key)
  return { ...r, calls, sent, recheck }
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
// 広い幅の上の段（見出し「一覧」の付いたまとまり）
const upper = () => within(panel()).getByRole('region', { name: '一覧' })

describe('Editor（結線図の、左のパネル）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('広い幅：上の段は「一覧」（タブの並びは無く、見出し。「足す」のタブは無い）。何も選んでいないとき、下の段（詳細）は空（案内の文は読み上げだけ。図の名前も出さない）', () => {
    renderEditor()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(within(panel()).getByRole('heading', { name: '一覧', level: 2 })).toBeInTheDocument()
    expect(within(upper()).getByRole('combobox', { name: '足す' })).toBeInTheDocument()
    expect(within(detail()).queryByRole('heading')).not.toBeInTheDocument()
    expect(within(detail()).queryByText('全体')).not.toBeInTheDocument()
    expect(within(detail()).getByText('図の中の箱か線を選んでください')).toHaveClass('visually-hidden')
    // 読み上げだけの文のほかに、文字は無い
    expect(detail().textContent).toBe('図の中の箱か線を選んでください')
  })

  test('図の箱を選ぶと、下の段（詳細）に実物のフォームが出る。上の段（一覧）は出たまま', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(upper()).toBeVisible()
    const selected = within(detail()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: '機器 メーカー PC-1 パソコン' })).toBeVisible()
    expect(within(selected).getByRole('textbox', { name: '名前' })).toBeVisible()
  })

  test('たたんであっても、選ぶと開く', async () => {
    localStorage.setItem('cx.panel', 'closed')
    const r = renderEditor()
    expect(within(panel()).queryByRole('heading', { name: '一覧' })).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(upper()).toBeVisible()
    expect(within(detail()).getByRole('region', { name: '選んだもの' })).toBeVisible()
  })

  test('端子から端子へ引くと、選ぶ画面を出さずに、auto の要求を 1 回送る。位置は両端の箱の中ほど。図の枠には何も差し込まれない', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected })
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
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
    expect(upper()).toBeVisible()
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
    expect(within(panel()).getByRole('heading', { name: '実物' })).toBeVisible()
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    const monitor = within(rows[0]).getByRole('button', { name: '機器 メーカー MON-27 モニター' })
    await r.user.click(monitor)
    expect(upper()).toBeVisible()
    expect(within(detail()).getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(monitor).toHaveFocus()
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
  })

  test('一覧で、選んでいる行に aria-current="true"。もう一度押しても、選んだまま', async () => {
    const r = renderEditor()
    const rows = () => within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    const monitor = () => within(rows()[0]).getByRole('button', { name: '機器 メーカー MON-27 モニター' })
    expect(monitor()).not.toHaveAttribute('aria-current')
    await r.user.click(monitor())
    expect(monitor()).toHaveAttribute('aria-current', 'true')
    await r.user.click(monitor())
    expect(monitor()).toHaveAttribute('aria-current', 'true')
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
    // 図で選ぶと、一覧の印も移る
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(monitor()).not.toHaveAttribute('aria-current')
    expect(within(rows()[1]).getByRole('button', { name: '機器 メーカー PC-1 パソコン' })).toHaveAttribute('aria-current', 'true')
  })

  test('狭い画面：一覧で名前を押すと、「詳細」のタブに切り替わる', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const r = renderEditor()
    await r.user.click(tab('一覧'))
    expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    await r.user.click(within(rows[0]).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toHaveFocus()
  })

  test('詳細に書きかけがあるまま、一覧で別の行を選ぶと、詳細は新しい行の内容に替わる', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(detail()).getByRole('textbox', { name: '名前' }), '書きかけ')
    const rows = within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')
    await r.user.click(within(rows[0]).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    expect(within(detail()).getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(within(rows[0]).getByRole('button', { name: '機器 メーカー MON-27 モニター' })).toHaveFocus()
    expect(within(detail()).getByRole('textbox', { name: '名前' })).not.toHaveValue('書きかけ')
  })

  test('詳細の「つながり」の行を押すと、その線を選ぶ。押した行は無くなるので、焦点は選んだ線の見出しへ', async () => {
    const r = renderEditor({}, cableGraph, { start: cableGraph })
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    const links = within(detail()).getByRole('region', { name: 'つながり' })
    await r.user.click(within(links).getByRole('button', { name: 'HDMI 出力のつながりを選ぶ: メーカー MON-27 モニター' }))
    expect(screen.getByText('選択 {"type":"line","key":"k4"}')).toBeInTheDocument()
    expect(within(detail()).getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toHaveFocus()
    expect(upper()).toBeVisible()
  })

  test('詳細のボタンに焦点があるとき Esc → 詳細は空になり、フォーカスは詳細の読み上げの文へ', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    within(detail()).getByRole('button', { name: 'この図から外す' }).focus()
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(within(detail()).getByText('図の中の箱か線を選んでください').closest('p')).toHaveFocus()
    // 焦点の置き場は、目に見えない 1 px の文ではなく、詳細の高さいっぱいの段落（焦点の輪が見えるように）
    const target = document.activeElement as HTMLElement
    expect(target).toHaveClass('panel-empty-target')
    expect(target).not.toHaveClass('visually-hidden')
    expect(within(target).getByText('図の中の箱か線を選んでください')).toHaveClass('visually-hidden')
    expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(upper()).toBeVisible()
  })

  test('図に焦点があるとき Esc → 選ぶのをやめる。焦点は図のまま', async () => {
    const r = renderEditor()
    const pick = screen.getByRole('button', { name: 'PC を選ぶ' })
    await r.user.click(pick)
    expect(pick).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
    expect(pick).toHaveFocus()
  })

  test('一覧の行に焦点があるとき Esc → 選ぶのをやめる。焦点は行のまま', async () => {
    const r = renderEditor()
    const monitor = within(within(panel()).getByRole('region', { name: '実物' })).getByRole('button', { name: '機器 メーカー MON-27 モニター' })
    await r.user.click(monitor)
    expect(screen.getByText('選択 {"type":"item","itemId":2}')).toBeInTheDocument()
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(monitor).toHaveFocus()
    expect(monitor).not.toHaveAttribute('aria-current')
  })

  test('名前の欄で Esc を押しても、選ぶのをやめない（書きかけも残る）', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    const name = within(detail()).getByRole('textbox', { name: '名前' })
    await r.user.type(name, '書きかけ')
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    expect(name).toHaveValue('書きかけ')
    expect(name).toHaveFocus()
  })

  test('消す前の確かめが開いているとき、Esc は確かめだけを閉じ、選ぶのをやめない', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(within(detail()).getByRole('button', { name: '実物を消す' }))
    await r.user.keyboard('{Escape}')
    expect(within(detail()).queryByRole('button', { name: '削除を確定する' })).not.toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    expect(within(detail()).getByRole('button', { name: '実物を消す' })).toHaveFocus()
  })

  test('ケーブルを選ぶ欄の中で Esc → 欄だけが閉じ、線は選んだまま。焦点は「ケーブルを替える」へ', async () => {
    const r = renderEditor(
      { 'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 })] }) },
      cableGraph,
      { start: cableGraph },
    )
    await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
    const open = within(detail()).getByRole('button', { name: 'ケーブルを替える' })
    await r.user.click(open)
    ;(await within(detail()).findByRole('button', { name: 'HDMI ケーブル' })).focus()
    await r.user.keyboard('{Escape}')
    expect(within(detail()).queryByRole('heading', { name: '替えるケーブルを選ぶ' })).not.toBeInTheDocument()
    expect(screen.getByText('選択 {"type":"line","key":"k4"}')).toBeInTheDocument()
    expect(open).toHaveFocus()
    // もう一度 Esc（焦点は詳細のボタン）→ 選ぶのをやめる
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('狭い画面：「詳細」のタブで Esc → 詳細は空になり、タブは「詳細」のまま', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    within(panel()).getByRole('button', { name: 'この図から外す' }).focus()
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(tab('詳細')).toHaveAttribute('aria-selected', 'true')
    expect(tab('詳細')).toHaveAttribute('aria-expanded', 'true')
    expect(within(panel()).getByText('図の中の箱か線を選んでください').closest('p')).toHaveFocus()
  })

  test('「一覧」の中は、上から、入力（足す）、実物の表、開け閉めする節「部屋の実物をまとめて載せる」（最初は閉じている）。定義の節（定義から置く、探して取り込む）は無い', async () => {
    const r = renderEditor()
    const box = within(upper()).getByRole('combobox', { name: '足す' })
    const table = within(upper()).getByRole('region', { name: '実物' })
    const rooms = within(upper()).getByRole('region', { name: '部屋の実物をまとめて載せる' })
    expect(box.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(table.compareDocumentPosition(rooms) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const toggle = within(rooms).getByRole('button', { name: '部屋の実物をまとめて載せる' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(rooms).queryByRole('combobox', { name: '部屋' })).not.toBeInTheDocument()
    await r.user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(panel()).queryByRole('region', { name: '定義から置く' })).not.toBeInTheDocument()
    expect(within(panel()).queryByRole('region', { name: '探して取り込む' })).not.toBeInTheDocument()
    expect(within(panel()).queryByRole('button', { name: /を置く$/ })).not.toBeInTheDocument()
  })

  test('狭い幅で、タブを替えて戻っても、入力と節の開け閉めが残る（実物の名前、足すの入力、部屋の実物の節）', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '名前' }), '書斎の PC')
    await r.user.click(tab('一覧'))
    const list = screen.getByRole('tabpanel', { name: '一覧' })
    await r.user.type(within(list).getByRole('combobox', { name: '足す' }), '予備')
    await r.user.click(within(list).getByRole('button', { name: '部屋の実物をまとめて載せる' }))
    await r.user.click(tab('詳細'))
    expect(within(panel()).getByRole('textbox', { name: '名前' })).toHaveValue('書斎の PC')
    await r.user.click(tab('一覧'))
    expect(within(list).getByRole('combobox', { name: '足す' })).toHaveValue('予備')
    expect(within(list).getByRole('button', { name: '部屋の実物をまとめて載せる' })).toHaveAttribute('aria-expanded', 'true')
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
    // 欄の外（詳細のボタン）で Esc を押して、選ぶのをやめる（書きかけは消える）
    within(panel()).getByRole('button', { name: 'この図から外す' }).focus()
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c9"}')).toBeInTheDocument()
  })

  test('選んでいる箱を、たたんだ状態から押し直すと、開いて詳細に出る（上の段は一覧のまま）', async () => {
    const r = renderEditor()
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    expect(upper()).toBeVisible()
    await r.user.click(within(panel()).getByRole('button', { name: 'パネルをたたむ' }))
    expect(within(panel()).queryByRole('heading', { name: '一覧' })).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: 'PC を押す' }))
    expect(upper()).toBeVisible()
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

  test('つないだ後、取り直しが届く前に Esc で選ぶのをやめると、取り直しの後も、線を選ばない', async () => {
    const r = renderEditor({ 'POST /api/places/1/connections': connected }, joinedGraph, { deferred: true })
    await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力からモニターの HDMI 入力へ引く' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '取り直しを届ける' })).toBeEnabled())
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '取り直しを届ける' }))
    expect(await screen.findByText('線 c9')).toBeInTheDocument()
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('狭い幅で、つないだ後、取り直しが届く前に別のタブを開くと、取り直しの後も、線を選ばない（タブも変えない）', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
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
  describe('一覧は、場所の実物の全部（この図に無い実物も、薄く）', () => {
    // 図 1 に PC（1）とモニター（2）、その間にケーブル 4（線 k4）。予備の PC（3）は、書斎に置いてあり、図 1 に無い
    const offGraph = graphOf({
      ...cableGraph,
      items: [...cableGraph.items, itemOf({ id: 3, name: '予備の PC', room_id: 7 })],
      rooms: [{ id: 7, name: '書斎', width_cm: 400, depth_cm: 300 }],
      diagram_items: [
        { diagram_id: 1, item_id: 1, x: 0, y: 0 },
        { diagram_id: 1, item_id: 2, x: 300, y: 0 },
      ],
    })
    // 予備の PC を図 1 に載せた後
    const putGraph = { ...offGraph, diagram_items: [...offGraph.diagram_items, { diagram_id: 1, item_id: 3, x: 0, y: 200 }] }
    const list = () => within(panel()).getByRole('region', { name: '実物' })
    const rowOf = (name: RegExp) => within(list()).getAllByRole('listitem').find((li) => name.test(li.textContent ?? '')) as HTMLElement
    const spareRow = () => rowOf(/予備の PC/)
    const spareName = () => within(spareRow()).getByRole('button', { name: '機器 予備の PC この図に無い' })

    test('出ていない実物は薄い行（is-off）で、「この図に無い」と添える。見出しで分けない（「結線」の段は無い）', () => {
      renderEditor({}, offGraph, { start: offGraph })
      expect(within(list()).getAllByRole('listitem').map((li) => li.querySelector('.list-name')?.textContent)).toEqual([
        'HDMI ケーブル（150 cm）',
        'メーカー MON-27 モニター',
        'メーカー PC-1 パソコン',
        '予備の PC',
      ])
      expect(spareRow()).toHaveClass('is-off')
      expect(within(spareRow()).getByText('この図に無い')).toBeInTheDocument()
      expect(rowOf(/HDMI ケーブル/)).not.toHaveClass('is-off')
      expect(within(panel()).queryByRole('heading', { name: '結線' })).not.toBeInTheDocument()
      expect(within(panel()).queryByRole('heading', { name: '実物と結線' })).not.toBeInTheDocument()
      expect(within(panel()).queryByText('だけを表示しています', { exact: false })).not.toBeInTheDocument()
    })

    test('出ていない行を押すと、行に印、詳細にその実物（名前、定義を見る、つながり、この図に載せる、実物を消す）。図の箱は選ばれない', async () => {
      const r = renderEditor({}, offGraph, { start: offGraph })
      await r.user.click(spareName())
      expect(spareName()).toHaveAttribute('aria-current', 'true')
      expect(spareRow()).toHaveClass('is-current')
      expect(spareName()).toHaveFocus()
      const d = detail()
      expect(within(d).getByRole('heading', { name: '機器 予備の PC' })).toBeInTheDocument()
      expect(within(d).getByRole('textbox', { name: '名前' })).toHaveValue('予備の PC')
      expect(within(d).getByRole('link', { name: '定義を見る' })).toBeInTheDocument()
      expect(within(d).getByRole('region', { name: 'つながり' })).toHaveTextContent('つながっていません')
      expect(within(d).getByRole('button', { name: 'この図に載せる' })).toBeInTheDocument()
      expect(within(d).getByRole('button', { name: '実物を消す' })).toBeInTheDocument()
      expect(within(d).queryByRole('button', { name: 'この図から外す' })).not.toBeInTheDocument()
      expect(screen.getByText('選択 なし')).toBeInTheDocument()
    })

    test('詳細の「この図に載せる」：箱が現れ、選ばれたまま（図でも選ばれる）。焦点は詳細の見出しへ', async () => {
      const r = renderEditor({ 'POST /api/diagrams/1/items': () => json({ ok: true }) }, putGraph, { start: offGraph })
      await r.user.click(spareName())
      await r.user.click(within(detail()).getByRole('button', { name: 'この図に載せる' }))
      await waitFor(() => expect(r.sent('POST /api/diagrams/1/items')).toHaveLength(1))
      expect((r.sent('POST /api/diagrams/1/items')[0].body as { items: { id: number }[] }).items.map((i) => i.id)).toEqual([3])
      await waitFor(() => expect(screen.getByText('選択 {"type":"item","itemId":3}')).toBeInTheDocument())
      expect(within(detail()).getByRole('button', { name: 'この図から外す' })).toBeInTheDocument()
      expect(within(detail()).getByRole('heading', { name: '機器 予備の PC' })).toHaveFocus()
      expect(spareRow()).not.toHaveClass('is-off')
      expect(within(spareRow()).getByRole('button', { name: '機器 予備の PC' })).toHaveAttribute('aria-current', 'true')
    })

    test('行の「この図に載せる」：選んでいるものは変わらず、詳細の書きかけは残る', async () => {
      const r = renderEditor({ 'POST /api/diagrams/1/items': () => json({ ok: true }) }, putGraph, { start: offGraph })
      await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
      await r.user.type(within(detail()).getByRole('textbox', { name: '名前' }), '書きかけ')
      await r.user.click(within(spareRow()).getByRole('button', { name: '予備の PCをこの図に載せる' }))
      await waitFor(() => expect(r.sent('POST /api/diagrams/1/items')).toHaveLength(1))
      await waitFor(() => expect(spareRow()).not.toHaveClass('is-off'))
      expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
      expect(within(detail()).getByRole('textbox', { name: '名前' })).toHaveValue('書きかけ')
      // 押したボタンは消えるので、焦点は、その行の名前のボタンへ
      expect(within(spareRow()).getByRole('button', { name: '機器 予備の PC' })).toHaveFocus()
    })

    test('選んでいた、この図に無い実物が、取り直しで消えると（ほかの画面で消された）、詳細は空に戻る。落ちない', async () => {
      // ルーター（5）も、この図に無い。ルーターを行から載せた後の取り直しで、予備の PC は消えている
      const start = { ...offGraph, items: [...offGraph.items, itemOf({ id: 5, name: 'ルーター' })] }
      const after = {
        ...start,
        items: start.items.filter((i) => i.id !== 3),
        diagram_items: [...start.diagram_items, { diagram_id: 1, item_id: 5, x: 0, y: 200 }],
      }
      const r = renderEditor({ 'POST /api/diagrams/1/items': () => json({ ok: true }) }, after, { start })
      await r.user.click(spareName())
      expect(within(detail()).getByRole('heading', { name: '機器 予備の PC' })).toBeInTheDocument()
      await r.user.click(within(list()).getByRole('button', { name: 'ルーターをこの図に載せる' }))
      await waitFor(() => expect(within(list()).queryByText('予備の PC')).not.toBeInTheDocument())
      expect(within(detail()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
      expect(detail()).toHaveTextContent(/^図の中の箱か線を選んでください$/)
      expect(within(list()).getAllByRole('button').filter((b) => b.getAttribute('aria-current') === 'true')).toHaveLength(0)
    })

    test('詳細の書きかけは、「この図に載せる」を押しても残る（同じ実物のまま）', async () => {
      const r = renderEditor({ 'POST /api/diagrams/1/items': () => json({ ok: true }) }, putGraph, { start: offGraph })
      await r.user.click(spareName())
      await r.user.type(within(detail()).getByRole('textbox', { name: '名前' }), '！')
      await r.user.click(within(detail()).getByRole('button', { name: 'この図に載せる' }))
      await waitFor(() => expect(within(detail()).getByRole('button', { name: 'この図から外す' })).toBeInTheDocument())
      expect(within(detail()).getByRole('textbox', { name: '名前' })).toHaveValue('予備の PC！')
    })

    test('線として描くケーブルの行を押すと、その線が選ばれる。図で線を選んでも、その行に印', async () => {
      const r = renderEditor({}, offGraph, { start: offGraph })
      const cableName = () => within(rowOf(/HDMI ケーブル/)).getByRole('button', { name: 'ケーブル HDMI ケーブル（150 cm）' })
      await r.user.click(cableName())
      expect(screen.getByText('選択 {"type":"line","key":"k4"}')).toBeInTheDocument()
      expect(cableName()).toHaveAttribute('aria-current', 'true')
      expect(within(detail()).getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
      await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
      expect(cableName()).not.toHaveAttribute('aria-current')
      await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
      expect(cableName()).toHaveAttribute('aria-current', 'true')
    })

    test('種類で絞っても、一覧の行は減らない（絞りの知らせも出さない）。見えない線のケーブルの行は、その実物を選ぶ', async () => {
      const r = renderEditor({}, offGraph, { start: offGraph, only: 'power' })
      expect(screen.getByText('線 なし')).toBeInTheDocument()
      expect(within(list()).getAllByRole('listitem')).toHaveLength(4)
      expect(rowOf(/HDMI ケーブル/)).not.toHaveClass('is-off')
      expect(within(panel()).queryByText('だけを表示しています', { exact: false })).not.toBeInTheDocument()
      await r.user.click(within(rowOf(/HDMI ケーブル/)).getByRole('button', { name: /^ケーブル HDMI/ }))
      expect(within(rowOf(/HDMI ケーブル/)).getByRole('button', { name: /^ケーブル HDMI/ })).toHaveAttribute('aria-current', 'true')
      expect(within(detail()).getByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
      // 線として描くケーブルは、この図に載せられない（両端を載せれば線として出る）
      expect(within(detail()).queryByRole('button', { name: 'この図に載せる' })).not.toBeInTheDocument()
    })

    test('並べ替えを「種類」にすると、機器 → ケーブルの順。覚える', async () => {
      const r = renderEditor({}, offGraph, { start: offGraph })
      await r.user.click(within(list()).getByRole('radio', { name: '種類' }))
      expect(within(list()).getAllByRole('listitem').map((li) => li.querySelector('.list-name')?.textContent)).toEqual([
        'メーカー MON-27 モニター',
        'メーカー PC-1 パソコン',
        '予備の PC',
        'HDMI ケーブル（150 cm）',
      ])
      expect(localStorage.getItem('cx.list.sort')).toBe('kind')
    })

    test('図の上で選んだものの行に印が付き、見える所へ寄る', async () => {
      const scroll = vi.fn()
      Element.prototype.scrollIntoView = scroll
      try {
        const r = renderEditor({}, offGraph, { start: offGraph })
        await r.user.click(screen.getByRole('button', { name: 'PC を選ぶ' }))
        expect(within(rowOf(/パソコン/)).getByRole('button', { name: '機器 メーカー PC-1 パソコン' })).toHaveAttribute('aria-current', 'true')
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
        expect(scroll.mock.contexts.at(-1)).toBe(rowOf(/パソコン/))
      } finally {
        // @ts-expect-error jsdom には無いので、元に戻す
        delete Element.prototype.scrollIntoView
      }
    })

    test('この図に無い実物の 1 つずつの一覧（「この図に無い実物」の節）は無い。部屋を選んでまとめて載せるのは、一覧の表の下の節に残る', async () => {
      const r = renderEditor({}, offGraph, { start: offGraph })
      expect(within(panel()).queryByRole('region', { name: 'この図に無い実物' })).not.toBeInTheDocument()
      const rooms = within(upper()).getByRole('region', { name: '部屋の実物をまとめて載せる' })
      await r.user.click(within(rooms).getByRole('button', { name: '部屋の実物をまとめて載せる' }))
      expect(within(rooms).getByRole('button', { name: 'この部屋の実物を載せる（1 個）' })).toBeInTheDocument()
    })

    test('実物が 1 つも無いとき：「実物は、まだありません」と「実物を足す」（押すと、一覧の上の入力へ焦点。候補が開く）', async () => {
      const empty = graphOf({ items: [] })
      const r = renderEditor({ 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }) }, empty, { start: empty })
      expect(within(list()).getByText('実物は、まだありません')).toBeInTheDocument()
      await r.user.click(within(list()).getByRole('button', { name: '実物を足す' }))
      const box = within(upper()).getByRole('combobox', { name: '足す' })
      expect(box).toHaveFocus()
      expect(box).toHaveAttribute('aria-expanded', 'true')
    })

    test('狭い幅：「実物を足す」も、一覧のタブのまま、入力へ焦点', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
      const empty = graphOf({ items: [] })
      const r = renderEditor({ 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }) }, empty, { start: empty })
      await r.user.click(tab('一覧'))
      await r.user.click(within(list()).getByRole('button', { name: '実物を足す' }))
      expect(tab('一覧')).toHaveAttribute('aria-selected', 'true')
      expect(tab('一覧')).toHaveAttribute('aria-expanded', 'true')
      expect(within(screen.getByRole('tabpanel', { name: '一覧' })).getByRole('combobox', { name: '足す' })).toHaveFocus()
    })
  })
})

describe('Editor：挿し直す', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // 直接の線（PC の HDMI 出力 − モニターの HDMI 入力。結線 9。線 c9）を、モニターの USB-C へ挿し直した後（結線 10。線 c10）
  const replugged = connectionOf({ id: 10, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 22 } })
  const afterReplug = graphOf({ connections: [replugged] })
  const moveOk = () => json({ connections: [replugged], item: null, definition: null })

  test('図で線の端を掴んで挿し直す → move を送り、取り直した後、新しい線を選ぶ（直接の線は key が変わる）。「挿し直しました」', async () => {
    const r = renderEditor({ 'POST /api/connections/9/move': moveOk }, afterReplug, { start: joinedGraph })
    await r.user.click(screen.getByRole('button', { name: '直接の線を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: '線の端をモニターの USB-C へ挿し直す' }))
    await waitFor(() => expect(r.sent('POST /api/connections/9/move')).toHaveLength(1))
    expect(r.sent('POST /api/connections/9/move')[0].body).toEqual({ from: { item_id: 2, port_id: 21 }, to: { item_id: 2, port_id: 22 } })
    expect(await screen.findByText('選択 {"type":"line","key":"c10"}')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: '結線図の知らせ' })).getByRole('status')).toHaveTextContent('挿し直しました')
    expect(within(detail()).getByRole('heading', { name: '直接の線' })).toBeInTheDocument()
  })

  test('詳細の欄から挿し直す → 新しい線を選び、焦点は、その線の見出しへ', async () => {
    const r = renderEditor({ 'POST /api/connections/9/move': moveOk }, afterReplug, { start: joinedGraph })
    await r.user.click(screen.getByRole('button', { name: '直接の線を選ぶ' }))
    await r.user.click(within(detail()).getByRole('button', { name: '（メーカー MON-27 モニター — HDMI 入力）の側を挿し直す' }))
    await r.user.selectOptions(within(detail()).getByRole('combobox', { name: '挿し直す先' }), 'メーカー MON-27 モニター — USB-C')
    await r.user.click(within(detail()).getByRole('button', { name: '挿し直す' }))
    expect(await screen.findByText('選択 {"type":"line","key":"c10"}')).toBeInTheDocument()
    await waitFor(() => expect(within(detail()).getByRole('heading', { name: '直接の線' })).toHaveFocus())
    expect(within(detail()).getByRole('list', { name: '両端' })).toHaveTextContent('メーカー MON-27 モニター の USB-C')
  })

  test('結線が、ほかの画面で先に消されていた（404）→ 知らせの場所に文を出し、図を取り直す', async () => {
    const r = renderEditor({ 'POST /api/connections/9/move': () => failure(404, 'NOT_FOUND') }, graph, { start: joinedGraph })
    await r.user.click(screen.getByRole('button', { name: '直接の線を選ぶ' }))
    await r.user.click(screen.getByRole('button', { name: '線の端をモニターの USB-C へ挿し直す' }))
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByRole('alert')).toHaveTextContent(NOT_FOUND_TEXT)
    expect(r.recheck).toHaveBeenCalled()
  })

  test('ケーブルの線の長さを書きかけのまま挿し直しても、選んだまま。書きかけは残り、「選んでいません」の知らせは出さない', async () => {
    // ケーブルの線 k4 の、モニターの側（結線 2）を、モニターの USB-C へ
    const moved = connectionOf({ id: 12, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 22 } })
    const after = { ...cableGraph, connections: [cableGraph.connections[0], moved] }
    const r = renderEditor({ 'POST /api/connections/2/move': () => json({ connections: [moved], item: null, definition: null }) }, after, { start: cableGraph })
    await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
    const length = within(detail()).getByRole('textbox', { name: '長さ（cm）' })
    await r.user.clear(length)
    await r.user.type(length, '300')
    await r.user.click(screen.getByRole('button', { name: '線の端をモニターの USB-C へ挿し直す' }))
    await waitFor(() => expect(within(detail()).getByRole('list', { name: '両端' })).toHaveTextContent('メーカー MON-27 モニター の USB-C'))
    expect(screen.getByText('選択 {"type":"line","key":"k4"}')).toBeInTheDocument()
    expect(within(detail()).getByRole('textbox', { name: '長さ（cm）' })).toHaveValue('300')
    const status = within(screen.getByRole('group', { name: '結線図の知らせ' })).getByRole('status')
    expect(status).toHaveTextContent('挿し直しました')
    expect(status).not.toHaveTextContent(JOINED_KEPT_TEXT)
  })

  test('線の詳細で「ケーブルを替える」の欄を開いたまま、図で別の線を選ぶと、欄は閉じる', async () => {
    const both = { ...cableGraph, connections: [...cableGraph.connections, connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } })] }
    const r = renderEditor({}, both, { start: both })
    await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
    await r.user.click(within(detail()).getByRole('button', { name: 'ケーブルを替える' }))
    expect(within(detail()).getByRole('heading', { name: '替えるケーブルを選ぶ' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '直接の線を選ぶ' }))
    expect(within(detail()).queryByRole('heading', { name: 'はさむケーブルを選ぶ' })).not.toBeInTheDocument()
    await r.user.click(within(detail()).getByRole('button', { name: '（メーカー PC-1 パソコン — LAN）の側を挿し直す' }))
    await r.user.click(screen.getByRole('button', { name: 'ケーブルの線を選ぶ' }))
    expect(within(detail()).queryByRole('heading', { name: '替えるケーブルを選ぶ' })).not.toBeInTheDocument()
    expect(within(detail()).queryByRole('combobox', { name: '挿し直す先' })).not.toBeInTheDocument()
  })

  test('開いている間、「保存して置く」の置く先（placeTarget）を届け出る。定義で実物を作り、いまの図の見えている所に載せる。無くなれば外す', async () => {
    const made = itemOf({ id: 7, definition_id: 9 })
    const r = renderEditor({ 'POST /api/places/1/items': () => json({ item: made, definition: monitorDefinition() }, 201) })
    const place = placeTarget()
    expect(place).not.toBeNull()
    const outcome = await place!(summaryOf({ id: 9 }))
    expect(outcome).toEqual({ ok: true })
    expect(r.sent('POST /api/places/1/items')[0].body).toMatchObject({ diagram_id: 1, definition_id: 9, name: null, x: expect.any(Number), y: expect.any(Number) })
    r.unmount()
    expect(placeTarget()).toBeNull()
  })
})
