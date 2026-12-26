import { screen, waitFor, within } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram, roomOf } from '../test/places'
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
  afterEach(() => localStorage.clear())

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

  test('図を切り替えると、箱の並びが替わり、選択が外れ、図が作り直される（最初の収めをやり直す）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC を選ぶ' }))
    expect(screen.getByText('選択 {"type":"item","itemId":1}')).toBeInTheDocument()
    const before = Number(/\d+/.exec(screen.getByText(/^作り直し/).textContent ?? '')?.[0])
    await r.user.click(within(await openMenu(r)).getByRole('link', { name: '書斎' }))
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 40,50']))
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
    expect(screen.getByText(`作り直し ${before + 1}`)).toBeInTheDocument()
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
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 3 }), definition: graphDefinitionOf() }, 201),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    await r.user.click(await screen.findByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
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

  test('「この図に無い実物」の一覧に、同じ名前のボタンが 2 つ無い（「（題名）を載せる」）。種類は印', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(twoDiagrams({ diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 0)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const list = within(within(panel()).getByRole('region', { name: 'この図に無い実物' })).getAllByRole('list')[0]
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getAllByRole('img', { name: '機器' })).toHaveLength(2)
    expectUniqueNames(list)
  })

  test('「足す」に、この図に無い実物。1 つ載せると、見えている範囲の空いている所に置き、取り直す', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(++n === 1 ? twoDiagrams() : twoDiagrams({ diagram_items: [...twoDiagrams().diagram_items, onDiagram(2, -100, -55, 2)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/diagrams/2/items': () => json({ ok: true }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const off = within(panel()).getByRole('region', { name: 'この図に無い実物' })
    const rows = within(off).getAllByRole('listitem')
    expect(rows.map((li) => li.textContent)).toEqual([expect.stringContaining('メーカー MON-27 モニター')])
    await r.user.click(within(rows[0]).getByRole('button', { name: 'メーカー MON-27 モニターを載せる' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/diagrams/2/items'))
    const body = calls.find((c) => c.key === 'POST /api/diagrams/2/items')?.body as { items: { id: number; x: number; y: number }[] }
    expect(body.items).toHaveLength(1)
    expect(body.items[0].id).toBe(2)
    expect(Number.isInteger(body.items[0].x) && Number.isInteger(body.items[0].y)).toBe(true)
    await waitFor(() => expect(boxTexts()).toHaveLength(2))
    // 載せると、印が線に変わる
    expect(screen.getByText('線 c1')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: '相手の印' })).queryAllByRole('listitem')).toHaveLength(0)
    await waitFor(() => expect(within(panel()).getByRole('region', { name: 'この図に無い実物' })).toHaveTextContent('この図に無い実物はありません'))
  })

  test('載せるのが 422 の items（ほかの画面で実物が消されていた）→ 文を出し、取り直す（「足す」に消えた実物を残さない）', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(++n === 1 ? twoDiagrams() : twoDiagrams({ items: [graphOf().items[0]], connections: [], diagram_items: [onDiagram(1), onDiagram(1, 40, 50, 2)] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/diagrams/2/items': () => failure(422, 'VALIDATION', { items: '実物が見つかりません' }),
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const off = within(panel()).getByRole('region', { name: 'この図に無い実物' })
    await r.user.click(within(within(off).getAllByRole('listitem')[0]).getByRole('button', { name: /を載せる$/ }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('POST /api/diagrams/2/items'))
    expect(await within(panel()).findByText(/実物が見つかりません/)).toBeInTheDocument()
    await waitFor(() => expect(within(panel()).getByRole('region', { name: 'この図に無い実物' })).toHaveTextContent('この図に無い実物はありません'))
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
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const group = within(panel()).getByRole('group', { name: '部屋の実物をまとめて載せる' })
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

  test('「選択」の「この図から外す」：実物を消さずに図から外す（実物を消すのは別のボタン）。外すと「足す」に戻り、相手の箱に印', async () => {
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
    await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
    const items = within(panel()).getByRole('region', { name: '実物' })
    await r.user.click(within(within(items).getAllByRole('listitem')[1]).getByRole('button', { name: /を選ぶ$/ }))
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByText('図から外しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeInTheDocument()
    expect(within(selected).getByRole('button', { name: '実物を消す' })).toBeInTheDocument()
    await r.user.click(within(selected).getByRole('button', { name: 'この図から外す' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('DELETE /api/diagrams/1/items/2'))
    expect(calls.some((c) => c.key.startsWith('DELETE /api/items/'))).toBe(false)
    await waitFor(() => expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0']))
    expect(within(screen.getByRole('list', { name: '相手の印' })).getByRole('button', { name: '印 メーカー MON-27 モニター' })).toBeInTheDocument()
    await r.user.click(screen.getByRole('tab', { name: '足す' }))
    expect(within(within(panel()).getByRole('region', { name: 'この図に無い実物' })).getAllByRole('listitem')).toHaveLength(1)
  })

  test('種類で絞っているとき、相手が載っている図へのリンクも ?only= を引き継ぐ', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/2?only=video')
    await r.user.click(await screen.findByRole('button', { name: '印 メーカー MON-27 モニター' }))
    const selected = within(panel()).getByRole('region', { name: '選んだもの' })
    expect(within(selected).getByRole('link', { name: '全体' })).toHaveAttribute('href', '/places/1/diagrams/1?only=video')
  })

  test('相手の印を選ぶと、「選択」に相手の名前、「この図に載せる」、相手が載っている図へのリンク。載せると印が線に変わる', async () => {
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

  test('「一覧」に、この図の線と、相手がこの図に無い線（「（この図に無い）相手の名前」）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoDiagrams()) })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
    const lines = within(panel()).getByRole('region', { name: '結線' })
    const rows = within(lines).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('メーカー PC-1 パソコン — HDMI 出力')
    expect(rows[0]).toHaveTextContent('相手: （この図に無い）メーカー MON-27 モニター')
    // 実物の一覧は、この図に載っているものだけ
    expect(within(within(panel()).getByRole('region', { name: '実物' })).getAllByRole('listitem')).toHaveLength(1)
    await r.user.click(within(rows[0]).getByRole('button', { name: /の結線を選ぶ$/ }))
    expect(within(panel()).getByRole('heading', { name: 'この図に無い相手: メーカー MON-27 モニター' })).toHaveFocus()
  })

  test('「管理」：図を作ると、その図へ移る', async () => {
    let created = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(created ? graphOf({ diagrams: [{ id: 1, name: '全体' }, { id: 7, name: '居間' }] }) : graphOf()),
      'POST /api/places/1/diagrams': () => {
        created = true
        return json({ diagram: { id: 7, name: '居間' } }, 201)
      },
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('tab', { name: '管理' }))
    expect(within(panel()).getByRole('heading', { name: '全体' })).toBeInTheDocument()
    await r.user.click(within(panel()).getByRole('button', { name: '結線図を足す' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '結線図の名前' }), '居間')
    await r.user.click(within(panel()).getByRole('button', { name: '結線図を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/7'))
    expect(calls.find((c) => c.key === 'POST /api/places/1/diagrams')?.body).toEqual({ name: '居間' })
    expect(await screen.findByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('居間')
  })

  test('「管理」：名前を変える', async () => {
    let renamed = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ diagrams: [{ id: 1, name: renamed ? '書斎の机' : '全体' }] })),
      'PUT /api/diagrams/1': () => {
        renamed = true
        return json({ diagram: { id: 1, name: '書斎の机' } })
      },
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('tab', { name: '管理' }))
    await r.user.click(within(panel()).getByRole('button', { name: '名前を変える' }))
    const input = within(panel()).getByRole('textbox', { name: '結線図の名前' })
    await r.user.clear(input)
    await r.user.type(input, '書斎の机')
    await r.user.click(within(panel()).getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(within(panel()).getByRole('heading', { name: '書斎の机' })).toBeInTheDocument())
    expect(calls.find((c) => c.key === 'PUT /api/diagrams/1')?.body).toEqual({ name: '書斎の机' })
    expect(screen.getByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('書斎の机')
  })

  test('「管理」：20 枚を超えると、その旨の文', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'POST /api/places/1/diagrams': () => failure(409, 'TOO_MANY'),
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('tab', { name: '管理' }))
    await r.user.click(within(panel()).getByRole('button', { name: '結線図を足す' }))
    await r.user.type(within(panel()).getByRole('textbox', { name: '結線図の名前' }), '居間')
    await r.user.click(within(panel()).getByRole('button', { name: '結線図を作る' }))
    expect(await within(panel()).findByRole('alert')).toHaveTextContent('1 つの場所の結線図は 20 枚までです')
  })

  test('開いている図を消すと（確認の後）、最初の図へ移る。「実物と結線は消えません」と添える', async () => {
    let deleted = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(deleted ? graphOf() : twoDiagrams()),
      'DELETE /api/diagrams/2': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderAt('/places/1/diagrams/2')
    await r.user.click(await screen.findByRole('tab', { name: '管理' }))
    // 変える・消すは、アイコンだけ（名前と title）。消すは赤。足すは、アイコンと文字
    for (const name of ['名前を変える', '結線図を消す']) {
      const b = within(panel()).getByRole('button', { name })
      expect(b).toHaveAttribute('title', name)
      expect(b.textContent).toBe('')
    }
    expect(within(panel()).getByRole('button', { name: '結線図を消す' })).toHaveClass('icon-button-danger')
    expect(within(panel()).getByRole('button', { name: '結線図を足す' })).toHaveTextContent('結線図を足す')
    await r.user.click(within(panel()).getByRole('button', { name: '結線図を消す' }))
    expect(within(panel()).getByText('結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'DELETE /api/diagrams/2')).toBe(false)
    await r.user.click(within(panel()).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1'))
    expect(await screen.findByRole('button', { name: /^結線図を選ぶ/ })).toHaveTextContent('全体')
  })

  test('最後の 1 枚を消すと、図の無い状態の画面（「管理」で図を作る）', async () => {
    let deleted = false
    stubApi({
      'GET /api/places/1/graph': () => json(deleted ? graphOf({ diagrams: [], diagram_items: [] }) : graphOf()),
      'DELETE /api/diagrams/1': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderAt('/places/1/diagrams/1')
    await r.user.click(await screen.findByRole('tab', { name: '管理' }))
    await r.user.click(within(panel()).getByRole('button', { name: '結線図を消す' }))
    await r.user.click(within(panel()).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1'))
    expect(await screen.findByText('結線図がありません')).toBeInTheDocument()
    expect(within(panel()).getByRole('heading', { name: '結線図を作る' })).toBeInTheDocument()
    expect(within(panel()).getByRole('textbox', { name: '結線図の名前' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^結線図を選ぶ/ })).not.toBeInTheDocument()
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

    test('名前を変える（404）', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? twoDiagrams() : gone()),
        'PUT /api/diagrams/2': () => failure(404, 'NOT_FOUND'),
      })
      const r = renderAt('/places/1/diagrams/2')
      await r.user.click(await screen.findByRole('tab', { name: '管理' }))
      await r.user.click(within(panel()).getByRole('button', { name: '名前を変える' }))
      await r.user.click(within(panel()).getByRole('button', { name: '保存する' }))
      await expectMoved(r)
    })

    test('消す（404）', async () => {
      let n = 0
      stubApi({
        'GET /api/places/1/graph': () => json(++n === 1 ? twoDiagrams() : gone()),
        'DELETE /api/diagrams/2': () => failure(404, 'NOT_FOUND'),
      })
      const r = renderAt('/places/1/diagrams/2')
      await r.user.click(await screen.findByRole('tab', { name: '管理' }))
      await r.user.click(within(panel()).getByRole('button', { name: '結線図を消す' }))
      await r.user.click(within(panel()).getByRole('button', { name: '削除を確定する' }))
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
      await r.user.click(await screen.findByRole('tab', { name: '足す' }))
      await r.user.click(within(panel()).getByRole('button', { name: /を載せる$/ }))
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
        'POST /api/places/1/items': () => failure(422, 'VALIDATION', { diagram_id: 'この場所の結線図を選んでください' }),
      })
      const r = renderAt('/places/1/diagrams/2')
      await r.user.click(await screen.findByRole('tab', { name: '足す' }))
      await r.user.click(await screen.findByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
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
      expect(screen.getByText('結線図がありません')).toBeInTheDocument()
    })
  })
})
