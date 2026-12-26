import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram, roomOf } from '../test/places'
import { renderWithProviders } from '../test/render'
import DiagramPage from './DiagramPage'
import { placeKeys } from './keys'
import { rememberDeleted } from '../app/lastOpened'
import type { DiagramProps } from './diagram/Diagram'

// jsdom では React Flow の大きさを測れないので、図はにせものに替える。
// にせものは、箱の題名と位置を出し、「実物 1 を動かす」で onMove を呼ぶ（小数の位置。丸めはページの仕事）
vi.mock('./diagram/Diagram', () => ({
  default: ({ boxes, lines, onMove, onConnect, viewRef, selection, reveal, onRevealed }: DiagramProps) => {
    // 見えている範囲の中央は (100.6, 50.2)。ほかの箱は無いものとする
    viewRef.current = { center: () => ({ x: 100.6, y: 50.2 }), rects: () => [] }
    return (
      <div>
        <ul aria-label="にせものの図">
          {boxes.map((b) => (
            <li key={b.itemId}>{`${b.title} ${b.x},${b.y}${b.dim ? ' 薄い' : ''}`}</li>
          ))}
        </ul>
        <p>{`線 ${lines.length}`}</p>
        <p>{`選択 ${selection ? JSON.stringify(selection) : 'なし'}`}</p>
        <p>{`見せる ${reveal ?? 'なし'}`}</p>
        <button type="button" onClick={onRevealed}>
          見せ終わる
        </button>
        <button type="button" onClick={() => onMove([{ itemId: 1, x: 10.6, y: -3.2 }])}>
          実物 1 を動かす
        </button>
        <button type="button" onClick={() => onConnect({ item_id: 1, port_id: 12 }, { item_id: 2, port_id: 22 })}>
          PC の LAN とモニターの USB-C をつなぐ
        </button>
        <button type="button" onClick={() => onConnect({ item_id: 1, port_id: 11 }, { item_id: 4, port_id: 31 })}>
          PC の HDMI 出力とケーブルの端 1 をつなぐ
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

const boxTexts = () => within(screen.getByRole('list', { name: 'にせものの図' })).getAllByRole('listitem').map((li) => li.textContent)

describe('DiagramPage', () => {
  test('読み込み中の後に、場所の名前と図', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf()) })
    renderAt('/places/1')
    expect(screen.getByText('読み込み中…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '自宅' })).toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'にせものの図' })).toBeInTheDocument()
    expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0', 'メーカー MON-27 モニター 300,0'])
    // 帯の場所の名前は、場所のモーダルを開くボタン（場所の一覧へ移る道）
    expect(screen.getByRole('button', { name: '自宅' })).toHaveAttribute('aria-haspopup', 'dialog')
  })

  test('帯に「結線図」（aria-current）と「配置図」のリンク。部屋のメニューは出さない', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })] })) })
    renderAt('/places/1')
    expect(await screen.findByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('href', '/places/1/plan')
    expect(screen.queryByRole('button', { name: /^部屋を選ぶ/ })).not.toBeInTheDocument()
  })

  test('無い場所（404）は「場所が見つかりません」と、一覧へのリンク', async () => {
    stubApi({ 'GET /api/places/9/graph': () => failure(404, 'NOT_FOUND') })
    renderAt('/places/9')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
  })

  test('この画面で消した場所の 404 は、「見つかりません」を出さずに、入口（/）へ置き換えで移る。ほかの 404 は、これまでどおり', async () => {
    stubApi({
      'GET /api/places/77/graph': () => failure(404, 'NOT_FOUND'),
      'GET /api/places/78/graph': () => failure(404, 'NOT_FOUND'),
    })
    rememberDeleted(77)
    const r = renderWithProviders(
      <Routes>
        <Route path="/" element={<p>入口</p>} />
        <Route path="/places/:id" element={<DiagramPage />} />
      </Routes>,
      { route: '/places/77', me: signedIn },
    )
    expect(await screen.findByText('入口')).toBeInTheDocument()
    expect(r.path()).toBe('/')
    expect(screen.queryByRole('heading', { name: '場所が見つかりません' })).not.toBeInTheDocument()
    r.unmount()
    renderAt('/places/78')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
  })

  test('数でない id は、問い合わせずに「場所が見つかりません」', async () => {
    const calls = stubApi({})
    renderAt('/places/abc')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  test('通信の失敗は、やり直せる', async () => {
    let n = 0
    stubApi({
      'GET /api/places/1/graph': () => (++n === 1 ? failure(500, 'SERVER_ERROR') : json(graphOf())),
    })
    const r = renderAt('/places/1')
    const alert = await screen.findByRole('alert')
    await r.user.click(within(alert).getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByRole('heading', { name: '自宅' })).toBeInTheDocument()
  })

  test('実物が 0 個なら「実物を置いてください」（図は出さない）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ items: [], definitions: [] })) })
    renderAt('/places/1')
    expect(await screen.findByText('実物を置いてください')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'にせものの図' })).not.toBeInTheDocument()
  })

  test('箱を動かす → 整数に丸めた位置を保存し、図はその位置', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'PUT /api/diagrams/1/layout': () => json({ ok: true }),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('PUT /api/diagrams/1/layout'))
    expect(calls.find((c) => c.key === 'PUT /api/diagrams/1/layout')?.body).toEqual({ items: [{ id: 1, x: 11, y: -3 }] })
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 11,-3'))
    expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('保存の失敗 → 「位置を保存できませんでした」。graph を取り直し、図はサーバの位置に戻る', async () => {
    let resolvePut: (r: Response) => void = () => {}
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'PUT /api/diagrams/1/layout': () => new Promise<Response>((res) => (resolvePut = res)),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    // 送っている間は、動かした位置のまま
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 11,-3'))
    resolvePut(failure(500, 'SERVER_ERROR'))
    expect(await screen.findByRole('alert')).toHaveTextContent('位置を保存できませんでした')
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 0,0'))
    // 保存は送り直さない
    expect(calls.filter((c) => c.key === 'PUT /api/diagrams/1/layout')).toHaveLength(1)
  })

  test('左のパネルの「一覧」のタブに、実物と結線', async () => {
    const graph = graphOf({
      definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
      items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3, name: '予備の PC' }), itemOf({ id: 4, definition_id: 3 })],
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
        connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
        connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' }),
      ],
    })
    stubApi({ 'GET /api/places/1/graph': () => json(graph) })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
    expect(screen.getByRole('heading', { name: '実物と結線' })).toBeVisible()
    expect(within(screen.getByRole('region', { name: '実物' })).getAllByRole('listitem')).toHaveLength(4)
    expect(within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')).toHaveLength(2)
    // 同じ内容の一覧を 2 つ置かない
    expect(screen.queryByText('一覧で見る')).not.toBeInTheDocument()
  })

  test('サーバの内容が壊れている（定義の無い実物）→ 誤りの文', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ definitions: [graphDefinitionOf()] })) })
    renderAt('/places/1')
    expect(await screen.findByRole('alert')).toHaveTextContent('場所の内容を読めませんでした')
  })

  test('実物を置く：見えている範囲の中央の近くに、整数の位置で置き、取り直す', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? graphOf() : graphOf({ items: [...graphOf().items, itemOf({ id: 3 })] })),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, maker: 'メーカー', model: 'PC-1', name: 'パソコン' })] }),
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 3 }), definition: graphDefinitionOf() }, 201),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(await screen.findByText('置きました：メーカー PC-1 パソコン')).toBeInTheDocument()
    const body = calls.find((c) => c.key === 'POST /api/places/1/items')?.body as { x: number; y: number }
    expect(Number.isInteger(body.x) && Number.isInteger(body.y)).toBe(true)
    // 箱の中心が、見えている範囲の中央（100.6, 50.2）の近く
    expect(Math.abs(body.x - 100)).toBeLessThan(200)
    expect(Math.abs(body.y - 50)).toBeLessThan(200)
    await waitFor(() => expect(boxTexts()).toHaveLength(3))
    // 「足す」のタブは開いたまま（続けて置ける）
    expect(screen.getByRole('tab', { name: '足す' })).toHaveAttribute('aria-selected', 'true')
    // 置いた実物を、図に「見せる」ように頼む（見えている範囲の外なら、図が全体を収め直す）。図が終えたら消える
    expect(screen.getByText('見せる 3')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '見せ終わる' }))
    expect(screen.getByText('見せる なし')).toBeInTheDocument()
  })

  test('線を引いて、汎用のケーブルが入る → 取り直した後、ケーブルの線を選ぶ。作ったケーブルの実物は、見せるように頼まない', async () => {
    const cable = cableDefinition()
    const added = [
      connectionOf({ id: 8, a: { item_id: 1, port_id: 12 }, b: { item_id: 5, port_id: 31 } }),
      connectionOf({ id: 9, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 22 } }),
    ]
    let posted = false
    const after = () =>
      graphOf({
        definitions: [graphDefinitionOf(), monitorDefinition(), cable],
        items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 5, definition_id: cable.id })],
        connections: added,
      })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(posted ? after() : graphOf()),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/places/1/connections': () => {
        posted = true
        return json({ connections: added, item: itemOf({ id: 5, definition_id: cable.id }), definition: cable }, 201)
      },
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
    expect(await screen.findByText('選択 {"type":"line","key":"k5"}')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'ケーブル: HDMI ケーブル（150 cm）' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '長さ（cm）' })).toBeInTheDocument()
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(notices.getByText('HDMI ケーブル をはさんでつなぎました')).toBeInTheDocument()
    expect(screen.getByText('見せる なし')).toBeInTheDocument()
    expect(calls.filter((c) => c.key === 'POST /api/places/1/connections')).toHaveLength(1)
  })

  test('つないだ後の取り直しに失敗すると、その線は、後の取り直しが成功しても、勝手に選ばない', async () => {
    const added = connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } })
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () => {
        n += 1
        if (n === 2) return failure(500, 'INTERNAL')
        return json(n === 1 ? graphOf() : graphOf({ connections: [added] }))
      },
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/places/1/connections': () => json({ connections: [added], item: null, definition: null }, 201),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
    expect(screen.getByText('線 0')).toBeInTheDocument()
    // 別の操作の取り直しの代わり
    await act(() => r.client.invalidateQueries({ queryKey: placeKeys.graph(1) }))
    expect(await screen.findByText('線 1')).toBeInTheDocument()
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('つないだ結果に警告 → 消せる知らせ', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'GET /api/places': () => json({ places: [] }),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/places/1/connections': () =>
        json(
          {
            connections: [connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' })],
            item: null,
            definition: null,
          },
          201,
        ),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
    // 文が出るのを待つ（status は、文が出る前から空で置いてある）
    const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
    expect(await notices.findByText('形が合っていません（LAN（RJ45） と USB-C）。つないだままにできます')).toBeInTheDocument()
    const status = notices.getByRole('status')
    await r.user.click(within(status).getByRole('button', { name: '知らせを閉じる' }))
    expect(screen.queryByText(/形が合っていません/)).not.toBeInTheDocument()
  })

  test('409 PORT_TAKEN → 文を出し、graph を取り直す。つなぎ方を選ぶ欄は出ない', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf()),
      'GET /api/definitions': () => json({ definitions: [] }),
      'POST /api/places/1/connections': () => failure(409, 'PORT_TAKEN'),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('そのポートは、すでにつながっています')
    expect(screen.queryByRole('region', { name: 'つなぎ方を選ぶ' })).not.toBeInTheDocument()
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
  })

  test('404 → 「見つかりません。ほかの画面で消された可能性があります」と取り直し。選択も消える', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? graphOf() : graphOf({ items: [itemOf({ id: 2, definition_id: 2 })] })),
      'DELETE /api/items/1': () => failure(404, 'NOT_FOUND'),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
    const item = within(await screen.findByRole('region', { name: '実物' })).getAllByRole('listitem')[0]
    await r.user.click(within(item).getByRole('button', { name: '選ぶ' }))
    expect(screen.getByRole('heading', { name: '機器: メーカー PC-1 パソコン' })).toHaveFocus()
    await r.user.click(screen.getByRole('button', { name: '実物を消す' }))
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('見つかりません。ほかの画面で消された可能性があります')
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
    await waitFor(() => expect(screen.queryByRole('region', { name: '選んだもの' })).not.toBeInTheDocument())
    expect(screen.getByText('選択 なし')).toBeInTheDocument()
  })

  test('位置の保存の途中に操作が終わっても、取り直しは保存の後（古い位置に戻らない）', async () => {
    let resolvePut: (r: Response) => void = () => {}
    let saved = false
    const graph = () =>
      graphOf({
        diagram_items: [onDiagram(1, saved ? 11 : 0, saved ? -3 : 0), onDiagram(2, 300, 0)],
        connections: [connectionOf({ id: 1 })],
      })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'PUT /api/diagrams/1/layout': () =>
        new Promise<Response>((res) => (resolvePut = (x) => {
          saved = true
          res(x)
        })),
      'DELETE /api/connections/1': () => json({ ok: true }),
      'GET /api/places': () => json({ places: [] }),
    })
    const r = renderAt('/places/1')
    await r.user.click(await screen.findByRole('button', { name: '実物 1 を動かす' }))
    await r.user.click(screen.getByRole('tab', { name: '一覧' }))
    const row = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')[0]
    await r.user.click(within(row).getByRole('button', { name: '外す' }))
    await waitFor(() => expect(calls.map((c) => c.key)).toContain('DELETE /api/connections/1'))
    // 保存が終わるまで、取り直さない
    await new Promise((res) => setTimeout(res, 20))
    expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(1)
    expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 11,-3')
    resolvePut(json({ ok: true }))
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(2))
    await waitFor(() => expect(boxTexts()[0]).toBe('メーカー PC-1 パソコン 11,-3'))
  })

  describe('種類で絞る（?only=）', () => {
    // PC（11 HDMI 出力、12 LAN、13 電源）、モニター（21 HDMI 入力、22 USB-C）、電源タップ（51、52 AC）。
    // PC の HDMI → モニター（映像）、PC の電源 → タップ（電源）
    const pcWithPower = graphDefinitionOf({
      ports: [...graphDefinitionOf().ports, { ...graphDefinitionOf().ports[1], id: 13, label: '電源', shape: 'ac' }],
    })
    const tap = graphDefinitionOf({
      id: 5,
      model: 'TAP',
      name: '電源タップ',
      ports: [
        { ...graphDefinitionOf().ports[1], id: 51, label: 'AC 1', shape: 'ac' },
        { ...graphDefinitionOf().ports[1], id: 52, label: 'AC 2', shape: 'ac' },
      ],
    })
    const filtered = () =>
      graphOf({
        definitions: [pcWithPower, monitorDefinition(), tap],
        items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 3, definition_id: 5 })],
        connections: [
          connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 2, port_id: 21 } }),
          connectionOf({ id: 2, a: { item_id: 1, port_id: 13 }, b: { item_id: 3, port_id: 51 } }),
        ],
      })

    test('?only=power で開くと、電源の線だけ。箱は消さず、電源の端子を持たない箱は薄い。位置は変えない', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      renderAt('/places/1/diagrams/1?only=power')
      expect(await screen.findByText('線 1')).toBeInTheDocument()
      expect(boxTexts()).toEqual(['メーカー PC-1 パソコン 0,0', 'メーカー MON-27 モニター 300,0 薄い', 'メーカー TAP 電源タップ 600,0'])
      expect(screen.getByRole('button', { name: /^種類で絞る/ })).toHaveTextContent('電源')
    })

    test('入口（/places/1?only=power）から最初の図へ移っても、絞ったまま', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1?only=power')
      expect(await screen.findByText('線 1')).toBeInTheDocument()
      expect(r.path()).toBe('/places/1/diagrams/1?only=power')
    })

    test('「一覧」のタブも同じ線だけ。「電源だけを表示しています」と、やめるリンク（押すと、すべての線に戻る）', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1/diagrams/1?only=power')
      await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
      expect(screen.getByText('電源だけを表示しています')).toBeVisible()
      const lines = within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')
      expect(lines.map((li) => li.querySelector('.list-text')?.textContent)).toEqual([
        'メーカー PC-1 パソコン — 電源相手: メーカー TAP 電源タップ — AC 1',
      ])
      // 実物は、どれも残る（箱を消さない）
      expect(within(screen.getByRole('region', { name: '実物' })).getAllByRole('listitem')).toHaveLength(3)
      await r.user.click(screen.getByRole('link', { name: 'すべて表示する' }))
      expect(r.path()).toBe('/places/1/diagrams/1')
      expect(await screen.findByText('線 2')).toBeInTheDocument()
      expect(screen.queryByText('電源だけを表示しています')).not.toBeInTheDocument()
      expect(within(screen.getByRole('region', { name: '結線' })).getAllByRole('listitem')).toHaveLength(2)
    })

    test('線が 1 本も残らない絞り方では、「一覧」に「この絞り込みの結線はありません」', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1/diagrams/1?only=audio')
      await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
      expect(within(screen.getByRole('region', { name: '結線' })).getByText('この絞り込みの結線はありません')).toBeInTheDocument()
      expect(screen.queryByText('結線はありません')).not.toBeInTheDocument()
    })

    test('絞っていないときは、「一覧」に絞りの知らせを出さない', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1/diagrams/1')
      await r.user.click(await screen.findByRole('tab', { name: '一覧' }))
      expect(screen.queryByText(/だけを表示しています/)).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'すべて表示する' })).not.toBeInTheDocument()
    })

    test('絞っている間に、仲間でない端子どうしをつなぐ → つなぐ操作は止めず、取り直した後に「いまの絞り込みでは表示されません」と知らせる', async () => {
      const added = connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } })
      let posted = false
      const calls = stubApi({
        'GET /api/places/1/graph': () => json(posted ? { ...filtered(), connections: [...filtered().connections, added] } : filtered()),
        'GET /api/places': () => json({ places: [] }),
        'GET /api/definitions': () => json({ definitions: [] }),
        'POST /api/places/1/connections': () => {
          posted = true
          return json({ connections: [added], item: null, definition: null }, 201)
        },
      })
      const r = renderAt('/places/1/diagrams/1?only=power')
      await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
      const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
      expect(await notices.findByText('つなぎました。いまの絞り込み（電源）では表示されません')).toBeInTheDocument()
      expect(calls.filter((c) => c.key === 'POST /api/places/1/connections')).toHaveLength(1)
      expect(r.path()).toBe('/places/1/diagrams/1?only=power')
    })

    test('「表示されません」の知らせは、絞り方を変えると消える（前の絞り方の名前のまま残らない）', async () => {
      const added = connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } })
      let posted = false
      stubApi({
        'GET /api/places/1/graph': () => json(posted ? { ...filtered(), connections: [...filtered().connections, added] } : filtered()),
        'GET /api/places': () => json({ places: [] }),
        'GET /api/definitions': () => json({ definitions: [] }),
        'POST /api/places/1/connections': () => {
          posted = true
          return json({ connections: [added], item: null, definition: null }, 201)
        },
      })
      const r = renderAt('/places/1/diagrams/1?only=power')
      await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
      const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
      expect(await notices.findByText('つなぎました。いまの絞り込み（電源）では表示されません')).toBeInTheDocument()
      await r.user.click(screen.getByRole('button', { name: /^種類で絞る/ }))
      await r.user.click(screen.getByRole('link', { name: '音声' }))
      expect(r.path()).toBe('/places/1/diagrams/1?only=audio')
      expect(screen.queryByText(/いまの絞り込み/)).not.toBeInTheDocument()
      // 元の絞り方に戻しても、出し直さない
      await r.user.click(screen.getByRole('button', { name: /^種類で絞る/ }))
      await r.user.click(screen.getByRole('link', { name: '電源' }))
      expect(r.path()).toBe('/places/1/diagrams/1?only=power')
      expect(screen.queryByText(/いまの絞り込み/)).not.toBeInTheDocument()
    })

    test('箱のケーブルの空いた端につなぐと、線は先の機器の端子で決まる。見えていれば「表示されません」と出さない', async () => {
      // HDMI ケーブル（実物 4）の端 2 は、モニターの USB-C につながっている（箱のケーブル）。USB に絞り、端 1 に PC の HDMI 出力をつなぐ。
      // つないだ両端の形（HDMI と HDMI）は USB でないが、まとまった線（PC の HDMI 出力 → モニターの USB-C）は USB の仲間に入る
      const base = graphOf({
        definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
        items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 4, definition_id: 3 })],
        connections: [connectionOf({ id: 1, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 22 } })],
      })
      const added = connectionOf({ id: 9, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } })
      let posted = false
      stubApi({
        'GET /api/places/1/graph': () => json(posted ? { ...base, connections: [...base.connections, added] } : base),
        'GET /api/places': () => json({ places: [] }),
        'GET /api/definitions': () => json({ definitions: [] }),
        'POST /api/places/1/connections': () => {
          posted = true
          return json({ connections: [added], item: null, definition: null }, 201)
        },
      })
      const r = renderAt('/places/1/diagrams/1?only=usb')
      expect(await screen.findByText('線 1')).toBeInTheDocument()
      await r.user.click(screen.getByRole('button', { name: 'PC の HDMI 出力とケーブルの端 1 をつなぐ' }))
      // 取り直した後、ケーブルは線にまとまる（箱は PC とモニターの 2 つ、線 1 本）
      await waitFor(() => expect(boxTexts()).toHaveLength(2))
      expect(screen.getByText('線 1')).toBeInTheDocument()
      expect(screen.queryByText(/いまの絞り込み/)).not.toBeInTheDocument()
    })

    test('仲間の端子をつないだときは、その知らせを出さない', async () => {
      stubApi({
        'GET /api/places/1/graph': () => json(filtered()),
        'GET /api/places': () => json({ places: [] }),
        'GET /api/definitions': () => json({ definitions: [] }),
        'POST /api/places/1/connections': () =>
          json({ connections: [connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 }, warning: 'shape' })], item: null, definition: null }, 201),
      })
      // LAN と USB-C は、USB の仲間に入る（両端で違えば両方）
      const r = renderAt('/places/1/diagrams/1?only=usb')
      await r.user.click(await screen.findByRole('button', { name: 'PC の LAN とモニターの USB-C をつなぐ' }))
      const notices = within(screen.getByRole('group', { name: '結線図の知らせ' }))
      expect(await notices.findByText(/形が合っていません/)).toBeInTheDocument()
      expect(screen.queryByText(/いまの絞り込み/)).not.toBeInTheDocument()
    })
  })
})
