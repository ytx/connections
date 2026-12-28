import { screen, waitFor, within } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram, roomOf } from '../test/places'
import { ManageHarness } from '../test/manage'
import { expectUniqueNames } from '../test/names'
import { renderWithProviders } from '../test/render'
import DiagramPage from './DiagramPage'
import type { DiagramProps } from './diagram/Diagram'
import type { Graph } from './types'

// 図はにせもの。箱（題名と位置）、相手の印（押せる）、選んでいるもの、作り直された回数（最初の収めのやり直し）を出す。
// 「実物 1 を動かしかける」は、まだ渡していない位置を残す（図が消えるときに渡す。本物の図の flush と同じ）
let mounts = 0
vi.mock('./diagram/Diagram', () => ({
  default: function FakeDiagram({ boxes, lines, stubs, onMove, onConnect, viewRef, selection, onSelectionChange, onPick }: DiagramProps) {
    const [mount] = useState(() => ++mounts)
    const pending = useRef(false)
    const onMoveRef = useRef(onMove)
    useEffect(() => {
      onMoveRef.current = onMove
    }, [onMove])
    useEffect(
      () => () => {
        if (pending.current) onMoveRef.current([{ itemId: 1, x: 5, y: 6 }])
      },
      [],
    )
    // 見えている範囲の中央は (0, 0)。ほかの箱は無いものとする
    viewRef.current = { center: () => ({ x: 0, y: 0 }), rects: () => [] }
    return (
      <div>
        <ul aria-label="にせものの図">
          {boxes.map((b) => (
            <li key={b.itemId}>{`${b.title} ${b.x},${b.y}`}</li>
          ))}
        </ul>
        <p>{`線 ${lines.map((l) => l.key).join(',') || 'なし'}`}</p>
        <p>{`作り直し ${mount}`}</p>
        <p>{`選択 ${selection ? JSON.stringify(selection) : 'なし'}`}</p>
        <ul aria-label="相手の印">
          {stubs.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => {
                  onSelectionChange({ type: 'stub', key: s.key })
                  onPick?.({ type: 'stub', key: s.key })
                }}
              >
                {`印 ${s.other.title}`}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => onSelectionChange({ type: 'item', itemId: 1 })}>
          PC を選ぶ
        </button>
        <button type="button" onClick={() => onMove([{ itemId: 1, x: 10.6, y: -3.2 }])}>
          実物 1 を動かす
        </button>
        <button type="button" onClick={() => (pending.current = true)}>
          実物 1 を動かしかける
        </button>
        <button type="button" onClick={() => onConnect({ item_id: 1, port_id: 12 }, { item_id: 2, port_id: 22 })}>
          PC の LAN とモニターの USB-C をつなぐ
        </button>
      </div>
    )
  },
}))

const renderAt = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id" element={<DiagramPage />} />
      <Route path="/places/:id/diagrams/:diagramId" element={<DiagramPage />} />
    </Routes>,
    { route, me: signedIn },
  )

// ページと、管理のモーダル（本物の枠の Modals と同じ条件で描く）
const renderManage = (route: string) =>
  renderWithProviders(
    <>
      <Routes>
        <Route path="/places/:id" element={<DiagramPage />} />
        <Route path="/places/:id/diagrams/:diagramId" element={<DiagramPage />} />
      </Routes>
      <ManageHarness />
    </>,
    { route, me: signedIn, root: true },
  )

const boxTexts = () => within(screen.getByRole('list', { name: 'にせものの図' })).queryAllByRole('listitem').map((li) => li.textContent)
const panel = () => screen.getByRole('complementary', { name: 'パネル' })
const notice = () => screen.getByRole('group', { name: '結線図の知らせ' })

// 図が 2 枚（1「全体」、2「書斎」）。全体に PC (0,0) とモニター (300,0)、書斎に PC だけ (40,50)。PC の HDMI とモニターがつながっている
function twoDiagrams(over: Partial<Graph> = {}): Graph {
  return graphOf({
    diagrams: [
      { id: 1, name: '全体' },
      { id: 2, name: '書斎' },
    ],
    diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 0), onDiagram(1, 40, 50, 2)],
    connections: [connectionOf({ id: 1 })],
    ...over,
  })
}

async function openMenu(r: ReturnType<typeof renderAt>) {
  await r.user.click(await screen.findByRole('button', { name: /^結線図を選ぶ/ }))
  return screen.getByRole('list', { name: '結線図を選ぶ' })
}

describe('DiagramPage（結線図が何枚でも）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    localStorage.clear()
    document.getElementById('root')?.remove()
  })

  test('/places/:id は、最初の図へ移る（履歴を残さない）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1')
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1'))
    expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0', 'メーカー MON-27 モニター 300,0'])
  })

  test('帯の「結線図を選ぶ」：ボタンはいまの図の名前。開くと図のリンクが並び（いまの図に aria-current）、押すとその図へ移る', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/1')
    expect(await screen.findByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('全体')
    const menu = await openMenu(r)
    const links = within(menu).getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('aria-current')])).toEqual([
      ['全体', '/places/1/diagrams/1', 'page'],
      ['書斎', '/places/1/diagrams/2', null],
    ])
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/1')
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    await r.user.click(links[1])
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/2'))
    expect(screen.getByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('書斎')
  })

  test('図が 1 枚だけでも、帯に「結線図を選ぶ」を出す', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf()) })
    const r = renderAt('/places/1/diagrams/1')
    const menu = await openMenu(r)
    expect(within(menu).getAllByRole('link').map((l) => l.textContent)).toEqual(['全体'])
  })

  test('図を切り替えると、箱の並びが替わり、図が作り直される（最初の収めをやり直す）。選んでいた実物は、選んだまま（新しい図の箱も選ばれる）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC を選ぶ' }))
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    const before = Number(/\d+/.exec(screen.getByText(/^作り直し/).textContent ?? '')?.[0])
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '書斎' }))
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 40,50']))
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    expect(within(panel()).getByRole('heading', { name: '機器 メーカー PC-1 パソコン' })).toBeInTheDocument()
    expect(screen.getByText(`作り直し ${before + 1}`)).toBeInTheDocument()
  })

  test('新しい図に箱が無い実物を選んでいたら、選んだまま（図では選ばれず、詳細に「この図に載せる」）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()), 'GET /api/definitions': () => json({ definitions: [] }) })
    const r = renderAt('/places/1/diagrams/1')
    await screen.findByRole('heading', { name: '一覧', level: 2 })
    await r.user.click(within(within(panel()).getByRole('region', { name: '実物' })).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '書斎' }))
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 40,50']))
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(within(selected).getByRole('button', { name: 'この図に載せる' })).toBeInTheDocument()
    expect(within(within(panel()).getByRole('region', { name: '実物' })).getByRole('button', { name: '機器 メーカー MON-27 モニター この図に無い' })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  test('相手の印を選んでいたときは、図を切り替えると、選択が外れる（いままでどおり）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('button', { name: '印 メーカー MON-27 モニター' }))
    expect(screen.getByText('選択 {"type":"stub","key":"s1-11"}')).toBeInTheDocument()
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '全体' }))
    await waitFor(() => expect(boxTexts()).toHaveLength(2))
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(within(panel()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
  })

  test('相手の印の詳細に「選ぶのをやめる」のボタンは無い。Esc で、選ぶのをやめる', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('button', { name: '印 メーカー MON-27 モニター' }))
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { level: 2 })).toBeInTheDocument()
    expect(within(selected).queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(within(panel()).queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument()
  })

  test('位置の保存は、開いている図の経路へ送る', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams()),
      'PUT /api/diagrams/2/layout': () => json({ ok: true }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('PUT /api/diagrams/2/layout'))
    expect(calls.find((c) => c.key === 'PUT /api/diagrams/2/layout')?.body).toEqual({ items: [{ id: 1, x: 11, y: -3 }] })
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 11,-3']))
    expect(calls.some((c) => c.key.includes('/places/1/layout'))).toBe(false)
  })

  test('図を切り替える前に残っていた位置は、前の図へ送る（新しい図へは送らない）', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams()),
      'PUT /api/diagrams/1/layout': () => json({ ok: true }),
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かしかける' }))
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '書斎' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('PUT /api/diagrams/1/layout'))
    expect(calls.find((c) => c.key === 'PUT /api/diagrams/1/layout')?.body).toEqual({ items: [{ id: 1, x: 5, y: 6 }] })
    expect(calls.some((c) => c.key === 'PUT /api/diagrams/2/layout')).toBe(false)
    // 新しい図の箱は、前の図の位置で動かない
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 40,50']))
  })

  test('位置を保存できなかった文は、図を離れて戻ると消えている', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams()),
      'PUT /api/diagrams/1/layout': () => failure(500, 'INTERNAL'),
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    expect(await within(notice()).findByText('位置を保存できませんでした')).toBeInTheDocument()
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '書斎' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/2'))
    expect(within(notice()).queryByText('位置を保存できませんでした')).not.toBeInTheDocument()
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '全体' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1'))
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0', 'メーカー MON-27 モニター 300,0']))
    expect(within(notice()).queryByText('位置を保存できませんでした')).not.toBeInTheDocument()
  })

  test('保存の途中で図を切り替え、前の図の保存が失敗しても、新しい図にも、戻った前の図にも、文を出さない', async () => {
    let reject: (r: Response) => void = () => {}
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams()),
      'PUT /api/diagrams/1/layout': () => new Promise<Response>((resolve) => (reject = resolve)),
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かしかける' }))
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '書斎' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('PUT /api/diagrams/1/layout'))
    reject(failure(500, 'INTERNAL'))
    // 失敗の後の取り直しが済むまで待つ
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph').length).toBeGreaterThan(1))
    expect(within(notice()).queryByText('位置を保存できませんでした')).not.toBeInTheDocument()
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '全体' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1'))
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0', 'メーカー MON-27 モニター 300,0']))
    expect(within(notice()).queryByText('位置を保存できませんでした')).not.toBeInTheDocument()
  })

  test('実物を作ると、開いている図に載る（diagram_id を送る）', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(
          ++n === 1
            ? twoDiagrams()
            : twoDiagrams({ items: [...graphOf().items, itemOf({ id: 3 })], diagram_items: [...twoDiagrams().diagram_items, onDiagram(3, 0, 0, 2)] }),
        ),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
      'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }),
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 3 }), definition: graphDefinitionOf() }, 201),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('combobox', { name: '足す' }))
    await r.user.click(await screen.findByRole('option', { name: /メーカー PC-1 パソコン/ }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/places/1/items'))
    expect(calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toMatchObject({ diagram_id: 2, definition_id: 1 })
    await waitFor(() => expect(boxTexts()).toHaveLength(2))
  })

  test('線を引いてつなぐときも、開いている図の diagram_id を送る。ケーブルが入ったときの位置は、この図の両端の箱の中ほど', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams()),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/places/1/connections': () => json({ connections: [], item: null, definition: null }, 201),
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/places/1/connections'))
    expect(calls.find((c) => c.key === 'POST /api/places/1/connections')?.body).toMatchObject({
      diagram_id: 1,
      via: { auto: true, x: 150, y: 0 },
    })
  })

  test('一覧の「この図に載せる」に、同じ名前のボタンが 2 つ無い（「（題名）をこの図に載せる」）。種類は印', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams({ diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 0)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
    })
    renderAt('/places/1/diagrams/2')
    await screen.findByRole('heading', { name: '一覧', level: 2 })
    const list = within(within(panel()).getByRole('region', { name: '実物' })).getByRole('list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getAllByRole('img', { name: '機器' })).toHaveLength(2)
    expect(within(list).getByRole('button', { name: 'メーカー PC-1 パソコンをこの図に載せる' })).toBeInTheDocument()
    expectUniqueNames(list)
  })

  test('一覧の、この図に無い実物の行から載せると、見えている範囲の空いている所に置き、取り直す', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(++n === 1 ? twoDiagrams() : twoDiagrams({ diagram_items: [...twoDiagrams().diagram_items, onDiagram(2, -100, -55, 2)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/diagrams/2/items': () => json({ ok: true }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await screen.findByRole('heading', { name: '一覧', level: 2 })
    const list = within(panel()).getByRole('region', { name: '実物' })
    const off = () => within(list).getAllByRole('listitem').filter((li) => li.classList.contains('is-off'))
    expect(off().map((li) => li.textContent)).toEqual([expect.stringContaining('メーカー MON-27 モニター')])
    await r.user.click(within(off()[0]).getByRole('button', { name: 'メーカー MON-27 モニターをこの図に載せる' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/diagrams/2/items'))
    const body = calls.find((c) => c.key === 'POST /api/diagrams/2/items')?.body as { items: { id: number; x: number; y: number }[] }
    expect(body.items).toHaveLength(1)
    expect(body.items[0].id).toBe(2)
    expect(Number.isInteger(body.items[0].x) && Number.isInteger(body.items[0].y)).toBe(true)
    await waitFor(() => expect(boxTexts()).toHaveLength(2))
    // 載せると、印が線に変わる
    expect(screen.getByText('線 c1')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: '相手の印' })).queryAllByRole('listitem')).toHaveLength(0)
    await waitFor(() => expect(off()).toHaveLength(0))
    // 押したボタンは消えるので、焦点は、その行の名前のボタンへ（取り直しは、送り終えた後に届く）
    expect(within(list).getByRole('button', { name: '機器 メーカー MON-27 モニター' })).toHaveFocus()
  })

  test('載せるのが 422 の items（ほかの画面で実物が消されていた）→ 文を出し、取り直す（一覧に消えた実物を残さない）', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(++n === 1 ? twoDiagrams() : twoDiagrams({ items: [graphOf().items[0]], connections: [], diagram_items: [onDiagram(1), onDiagram(1, 40, 50, 2)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/diagrams/2/items': () => failure(422, 'VALIDATION', { items: '実物が見つかりません' }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await screen.findByRole('heading', { name: '一覧', level: 2 })
    const list = within(panel()).getByRole('region', { name: '実物' })
    await r.user.click(within(list).getByRole('button', { name: /をこの図に載せる$/ }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/diagrams/2/items'))
    expect(await within(panel()).findByText(/実物が見つかりません/)).toBeInTheDocument()
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1))
    expect(within(list).queryByRole('button', { name: /をこの図に載せる$/ })).not.toBeInTheDocument()
  })

  test('部屋を選んで、その部屋の実物のうち、この図に無いものを 1 回でまとめて載せる。位置は互いに重ならない', async () => {
    const graph = twoDiagrams({
      definitions: [graphDefinitionOf(), monitorDefinition()],
      items: [
        itemOf({ room_id: 4 }),
        itemOf({ id: 2, definition_id: 2, room_id: 4 }),
        itemOf({ id: 3, definition_id: 2, name: '予備', room_id: 4 }),
        itemOf({ id: 5, name: '居間の PC', room_id: 6 }),
      ],
      rooms: [roomOf({ id: 4, name: '書斎' }), roomOf({ id: 6, name: '居間' })],
    })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graph),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/diagrams/2/items': () => json({ ok: true }),
    })
    const r = renderAt('/places/1/diagrams/2')
    const group = await screen.findByRole('region', { name: '部屋の実物をまとめて載せる' })
    await r.user.click(within(group).getByRole('button', { name: '部屋の実物をまとめて載せる' }))
    await r.user.selectOptions(within(group).getByRole('combobox', { name: '部屋' }), '書斎')
    await r.user.click(within(group).getByRole('button', { name: 'この部屋の実物を載せる（2 個）' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/diagrams/2/items'))
    const body = calls.find((c) => c.key === 'POST /api/diagrams/2/items')?.body as { items: { id: number; x: number; y: number }[] }
    // 実物 1 は、すでに載っているので送らない。居間の実物 5 も送らない
    expect(body.items.map((i) => i.id)).toEqual([2, 3])
    const [a, b] = body.items
    const apart = Math.abs(a.x - b.x) >= 200 || Math.abs(a.y - b.y) >= 110
    expect(apart).toBe(true)
  })

  test('「詳細」の「この図から外す」：実物を消さずに図から外す（実物を消すのは別のボタン）。外すと一覧の行が薄くなり、相手の箱に印', async () => {
    let removed = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(removed ? twoDiagrams({ diagram_items: [onDiagram(1), onDiagram(1, 40, 50, 2)] }) : twoDiagrams()),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'DELETE /api/diagrams/1/items/2': () => {
        removed = true
        return json({ ok: true })
      },
    })
    const r = renderAt('/places/1/diagrams/1')
    await screen.findByRole('heading', { name: '一覧', level: 2 })
    const items = within(panel()).getByRole('region', { name: '実物' })
    await r.user.click(within(items).getByRole('button', { name: '機器 メーカー MON-27 モニター' }))
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByText('図から外しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeInTheDocument()
    expect(within(selected).getByRole('button', { name: '実物を消す' })).toBeInTheDocument()
    await r.user.click(within(selected).getByRole('button', { name: 'この図から外す' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('DELETE /api/diagrams/1/items/2'))
    expect(calls.some((c) => c.key.startsWith('DELETE /api/items/'))).toBe(false)
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0']))
    expect(within(screen.getByRole('list', { name: '相手の印' })).getByRole('button', { name: '印 メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(within(items).getByRole('button', { name: 'メーカー MON-27 モニターをこの図に載せる' }).closest('li')).toHaveClass('is-off')
  })

  test('種類で絞っているとき、相手が載っている図へのリンクも ?only= を引き継ぐ', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/2?only=video')
    await r.user.click(await screen.findByRole('button', { name: '印 メーカー MON-27 モニター' }))
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('link', { name: '全体' })).toHaveAttribute('href', '/places/1/diagrams/1?only=video')
  })

  test('相手の印を選ぶと、「詳細」に相手の名前、「この図に載せる」、相手が載っている図へのリンク。載せると印が線に変わる', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(++n === 1 ? twoDiagrams() : twoDiagrams({ diagram_items: [...twoDiagrams().diagram_items, onDiagram(2, 0, 0, 2)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/diagrams/2/items': () => json({ ok: true }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('button', { name: '印 メーカー MON-27 モニター' }))
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('heading', { name: 'この図に無い相手: メーカー MON-27 モニター' })).toBeInTheDocument()
    expect(within(selected).getByText('メーカー PC-1 パソコン の HDMI 出力 は、メーカー MON-27 モニター につながっています')).toBeInTheDocument()
    expect(within(selected).getByRole('link', { name: '全体' })).toHaveAttribute('href', '/places/1/diagrams/1')
    await r.user.click(within(selected).getByRole('button', { name: 'この図に載せる' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/diagrams/2/items'))
    const sent = calls.find((c) => c.key === 'POST /api/diagrams/2/items')?.body as { items: { id: number }[] } | undefined
    expect(sent?.items.map((i) => i.id)).toEqual([2])
    await waitFor(() => expect(screen.getByText('線 c1')).toBeInTheDocument())
    expect(within(screen.getByRole('list', { name: '相手の印' })).queryAllByRole('listitem')).toHaveLength(0)
  })

  test('相手がどの図にも無いときは、その旨を出す', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams({ diagram_items: [onDiagram(1, 40, 50, 2)] })) })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('button', { name: '印 メーカー MON-27 モニター' }))
    expect(within(panel()).getByText('相手は、どの結線図にも載っていません')).toBeInTheDocument()
  })

  // 管理のモーダル（ManageModal。細かい動きは ManageModal.test）を、帯のメニューから開いて、ページと通して確かめる
  async function openManage(r: ReturnType<typeof renderManage>) {
    await r.user.click(await screen.findByRole('button', { name: /^結線図を選ぶ/ }))
    await r.user.click(screen.getByRole('button', { name: '結線図を管理…' }))
    return screen.findByRole('dialog', { name: '結線図を管理' })
  }

  test('帯のメニューの「結線図を管理…」で、管理のモーダル。図を作ると、その図へ移って閉じる（帯のメニューも、その図）', async () => {
    let created = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(created ? graphOf({ diagrams: [{ id: 1, name: '全体' }, { id: 7, name: '居間' }] }) : graphOf()),
      'POST /api/places/1/diagrams': () => {
        created = true
        return json({ diagram: { id: 7, name: '居間' } }, 201)
      },
    })
    const r = renderManage('/places/1/diagrams/1')
    const d = await openManage(r)
    expect(r.path()).toBe('/places/1/diagrams/1?m=manage')
    // 左のパネルに「管理」のタブは無い
    expect(within(panel()).queryByRole('tab', { name: '管理' })).not.toBeInTheDocument()
    await r.user.type(within(d).getByRole('textbox', { name: '結線図の名前' }), '居間')
    await r.user.click(within(d).getByRole('button', { name: '結線図を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/7'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/places/1/diagrams')?.body).toEqual({ name: '居間' })
    expect(await screen.findByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('居間')
  })

  test('管理のモーダルで名前を変えると、帯のメニューの名前も変わる', async () => {
    let renamed = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ diagrams: [{ id: 1, name: renamed ? '書斎の机' : '全体' }] })),
      'PUT /api/diagrams/1': () => {
        renamed = true
        return json({ diagram: { id: 1, name: '書斎の机' } })
      },
    })
    const r = renderManage('/places/1/diagrams/1')
    const d = await openManage(r)
    await r.user.click(await within(d).findByRole('button', { name: '全体の名前を変える' }))
    const input = within(d).getAllByRole('textbox', { name: '結線図の名前' })[0]
    await r.user.clear(input)
    await r.user.type(input, '書斎の机')
    await r.user.click(within(d).getByRole('button', { name: '保存する' }))
    expect(await within(d).findByRole('button', { name: '書斎の机' })).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/diagrams/1')?.body).toEqual({ name: '書斎の机' })
    expect(screen.getByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('書斎の机')
  })

  test('開いている図を管理のモーダルで消すと（確認の後）、最初の図へ移る。モーダルは開いたまま', async () => {
    let deleted = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(deleted ? graphOf() : twoDiagrams()),
      'DELETE /api/diagrams/2': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderManage('/places/1/diagrams/2')
    const d = await openManage(r)
    await r.user.click(await within(d).findByRole('button', { name: '書斎を消す' }))
    expect(within(d).getByText('結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'DELETE /api/diagrams/2')).toBe(false)
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=manage'))
    expect(screen.getByRole('dialog', { name: '結線図を管理' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('全体')
  })

  test('最後の 1 枚を消すと、図の無い状態の画面（「まだありません」と「結線図を作る」。押すと管理のモーダル）。左のパネルは無く、帯のメニューは出る', async () => {
    let deleted = false
    stubApi({
      'GET /api/places/1/graph': () => json(deleted ? graphOf({ diagrams: [], diagram_items: [] }) : graphOf()),
      'DELETE /api/diagrams/1': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderManage('/places/1/diagrams/1')
    const d = await openManage(r)
    await r.user.click(await within(d).findByRole('button', { name: '全体を消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1?m=manage'))
    await r.user.click(screen.getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1')
    expect(await screen.findByText('まだありません')).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'パネル' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '結線図を選ぶ' })).toHaveTextContent('結線図を選ぶ')
    const create = screen.getByRole('button', { name: '結線図を作る' })
    expect(create).toHaveAttribute('aria-haspopup', 'dialog')
    await r.user.click(create)
    expect(r.path()).toBe('/places/1?m=manage')
    expect(await screen.findByRole('dialog', { name: '結線図を管理' })).toBeInTheDocument()
  })

  test('入口から最初の図へ移るとき、管理のモーダル（?m=manage）は運ばない（作った後に閉じる移動と競って、開き直さない）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderManage('/places/1?m=manage')
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('無い図の id を開くと「結線図が見つかりません」と、入口へのリンク', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    renderAt('/places/1/diagrams/99')
    expect(await screen.findByRole('heading', { name: '結線図が見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '結線図の入口へ' })).toHaveAttribute('href', '/places/1')
    expect(screen.getByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('結線図を選ぶ')
  })

  describe('図が別の画面で消されていたとき：最初の図へ移り、理由の文を出す', () => {
    const gone = () => twoDiagrams({ diagrams: [{ id: 1, name: '全体' }], diagram_items: [onDiagram(1), onDiagram(2, 300)] })
    const goneText = '結線図が見つかりません。ほかの画面で消された可能性があります'

    async function expectMoved(r: ReturnType<typeof renderAt>) {
      await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1'))
      expect(await within(notice()).findByText(goneText)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('全体')
    }

    test('位置の保存（404）', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? twoDiagrams() : gone()),
        'PUT /api/diagrams/2/layout': () => failure(404, 'NOT_FOUND'),
      })
      const r = renderAt('/places/1/diagrams/2')
      await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
      await expectMoved(r)
    })

    test('載せる（404）', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? twoDiagrams() : gone()),
        'GET /api/definitions': () => json({ definitions: [] }),
        'POST /api/diagrams/2/items': () => failure(404, 'NOT_FOUND'),
      })
      const r = renderAt('/places/1/diagrams/2')
      await screen.findByRole('heading', { name: '一覧', level: 2 })
      await r.user.click(within(panel()).getByRole('button', { name: /をこの図に載せる$/ }))
      await expectMoved(r)
    })

    test('外す（404）', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? twoDiagrams() : gone()),
        'DELETE /api/diagrams/2/items/1': () => failure(404, 'NOT_FOUND'),
      })
      const r = renderAt('/places/1/diagrams/2')
      await r.user.click(await screen.findByRole('button', { name: 'PC を選ぶ' }))
      await r.user.click(within(panel()).getByRole('button', { name: 'この図から外す' }))
      await expectMoved(r)
    })

    test('実物を作る（422 の diagram_id）', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? twoDiagrams() : gone()),
        'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
        'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }),
        'POST /api/places/1/items': () => failure(422, 'VALIDATION', { diagram_id: 'この場所の結線図を選んでください' }),
      })
      const r = renderAt('/places/1/diagrams/2')
      await r.user.click(await screen.findByRole('combobox', { name: '足す' }))
      await r.user.click(await screen.findByRole('option', { name: /メーカー PC-1 パソコン/ }))
      await expectMoved(r)
    })

    test('図が 1 枚も残っていなければ、図の無い状態の画面に、理由の文', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? graphOf() : graphOf({ diagrams: [], diagram_items: [] })),
        'PUT /api/diagrams/1/layout': () => failure(404, 'NOT_FOUND'),
      })
      const r = renderAt('/places/1/diagrams/1')
      await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
      await waitFor(() => expect(r.path()).toBe('/places/1'))
      expect(await within(notice()).findByText(goneText)).toBeInTheDocument()
      expect(screen.getByText('まだありません')).toBeInTheDocument()
    })
  })
})
