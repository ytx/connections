import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { PlanHarness } from '../../test/plan'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { Item } from '../types'
import PlanPanel from './PlanPanel'
import type { PlanSelection } from './Plan'

// 書斎（部屋 4）。PC（定義 1、60 × 30 × 10）は (100, 80)、モニター（定義 2、大きさの登録なし）は (300, 200)。机（家具 8）
function serverWith(pc: Partial<Item> = {}, extra: Parameters<typeof stubApi>[0] = {}) {
  let items = [
    itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80, ...pc }),
    itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 300, plan_y_cm: 200 }),
  ]
  const graph = () =>
    graphOf({
      rooms: [roomOf({ id: 4 })],
      furniture: [furnitureOf({ id: 8, room_id: 4 })],
      definitions: [graphDefinitionOf({ width_cm: 60, depth_cm: 30, height_cm: 10 }), monitorDefinition()],
      items,
    })
  // 置き場所の PUT は、サーバと同じく、送った値で実物を書き換えて返す
  const place = (id: number) => (body: unknown) => {
    const b = body as { room_id: number | null; x_cm?: number; y_cm?: number; rotation?: 0 | 90 | 180 | 270; height_cm?: number | null }
    items = items.map((i) =>
      i.id !== id
        ? i
        : b.room_id === null
          ? { ...i, room_id: null, plan_x_cm: null, plan_y_cm: null, rotation: 0, height_cm: null }
          : { ...i, room_id: b.room_id, plan_x_cm: b.x_cm!, plan_y_cm: b.y_cm!, rotation: b.rotation!, height_cm: b.height_cm! },
    )
    return json({ item: items.find((i) => i.id === id) })
  }
  const calls = stubApi({
    'GET /api/places/1/graph': () => json(graph()),
    'PUT /api/items/1/placement': place(1),
    'PUT /api/items/2/placement': place(2),
    ...extra,
  })
  // 別のタブで変えた、の代わり（次の取り直しで見える）
  const change = (id: number, over: Partial<Item>) => (items = items.map((i) => (i.id === id ? { ...i, ...over } : i)))
  return { calls, change, bodies: (key: string) => calls.filter((c) => c.key === key).map((c) => c.body) }
}

function renderPanel(selection: PlanSelection, onClose = vi.fn(), route = '/places/1/plan/4') {
  const r = renderWithProviders(
    <PlanHarness roomId={4}>
      {({ graph, plan, actions }) => <PlanPanel graph={graph} plan={plan} selection={selection} actions={actions} onClose={onClose} />}
    </PlanHarness>,
    { route, me: signedIn },
  )
  return { ...r, onClose }
}

const heightInput = () => screen.getByLabelText('床からの高さ（cm）')

describe('PlanPanel（実物）', () => {
  test('名前、定義の大きさ、向き、結線図へのリンク', async () => {
    serverWith()
    renderPanel({ type: 'item', id: 1 })
    const panel = await screen.findByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading', { name: '機器 PC' })).toBeInTheDocument()
    // 見出しの行は見出しだけ（「選ぶのをやめる」のボタンは無い。Esc と、図の空いた所でやめる）
    expect(within(panel).queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('heading', { level: 2 })).toHaveClass('selection-panel-head')
    expect(within(panel).getByText('大きさ：60 × 30 × 10 cm')).toBeInTheDocument()
    expect(within(panel).queryByText('大きさの登録がありません')).not.toBeInTheDocument()
    expect(within(panel).getByText('向き：0 度')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: '結線図で見る' })).toHaveAttribute('href', '/places/1')
    // 「90 度回す」は、↻ と文字。「向き：0 度」と同じ行
    const rotate = within(panel).getByRole('button', { name: '90 度回す' })
    expect(rotate).toHaveTextContent('90 度回す')
    expect(rotate.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(rotate.parentElement).toHaveTextContent('向き：0 度')
  })

  test('種類で絞っているとき、「結線図で見る」は ?only= を引き継ぐ', async () => {
    serverWith()
    renderPanel({ type: 'item', id: 1 }, vi.fn(), '/places/1/plan/4?only=power')
    const panel = await screen.findByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('link', { name: '結線図で見る' })).toHaveAttribute('href', '/places/1?only=power')
  })

  test('実物の名前を変える（結線図の「詳細」と同じ欄）。送ると取り直し、見出しが新しい名前になる。空にすると null（定義の名前）', async () => {
    const server = serverWith(
      {},
      {
        'PUT /api/items/1': (body: unknown) => {
          const name = (body as { name: string | null }).name
          server.change(1, { name })
          return json({ item: itemOf({ id: 1, name, room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }) })
        },
      },
    )
    const calls = server.calls
    const r = renderPanel({ type: 'item', id: 1 })
    const panel = await screen.findByRole('region', { name: '選んだもの' })
    const field = within(panel).getByRole('textbox', { name: '名前' })
    expect(field).toHaveValue('PC')
    expect(field).toHaveAccessibleDescription('空にすると、定義の名前を出します')
    await r.user.clear(field)
    await r.user.type(field, '書斎の PC')
    await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
    expect(await within(panel).findByText('保存しました')).toBeInTheDocument()
    expect(calls.filter((c) => c.key === 'PUT /api/items/1').map((c) => c.body)).toEqual([{ name: '書斎の PC', cable_length_cm: null }])
    expect(await within(panel).findByRole('heading', { name: '機器 書斎の PC' })).toBeInTheDocument()
    await r.user.clear(within(panel).getByRole('textbox', { name: '名前' }))
    await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(calls.filter((c) => c.key === 'PUT /api/items/1')).toHaveLength(2))
    expect(calls.filter((c) => c.key === 'PUT /api/items/1')[1].body).toEqual({ name: null, cable_length_cm: null })
  })

  test('実物の名前の誤り（422）は、欄の下に出す', async () => {
    serverWith({}, { 'PUT /api/items/1': () => failure(422, 'VALIDATION', { name: '名前は 100 文字までです' }) })
    const r = renderPanel({ type: 'item', id: 1 })
    const panel = await screen.findByRole('region', { name: '選んだもの' })
    await r.user.type(within(panel).getByRole('textbox', { name: '名前' }), '2')
    await r.user.click(within(panel).getByRole('button', { name: '保存する' }))
    const field = within(panel).getByRole('textbox', { name: '名前' })
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'))
    expect(field).toHaveAccessibleDescription(/名前は 100 文字までです/)
  })

  test('大きさの無い定義には「大きさの登録がありません」と、定義を直す画面へのリンク', async () => {
    serverWith()
    renderPanel({ type: 'item', id: 2 })
    const panel = await screen.findByRole('region', { name: '選んだもの' })
    expect(within(panel).getByText('大きさの登録がありません')).toBeInTheDocument()
    // 定義の変更のモーダルを開くリンク（いまの URL に ?m=def-edit:{id}）
    expect(within(panel).getByRole('link', { name: '定義に大きさを入れる' })).toHaveAttribute('href', '/places/1/plan/4?m=def-edit:2')
  })

  test('「90 度回す」を 4 回 → 向きは 90、180、270、0 の順に送られ、位置と高さは変わらない', async () => {
    const server = serverWith({ height_cm: 72.5 })
    const r = renderPanel({ type: 'item', id: 1 })
    for (const deg of [90, 180, 270, 0]) {
      await r.user.click(await screen.findByRole('button', { name: '90 度回す' }))
      expect(await screen.findByText(`向き：${deg} 度`)).toBeInTheDocument()
    }
    expect(server.bodies('PUT /api/items/1/placement')).toEqual(
      [90, 180, 270, 0].map((rotation) => ({ room_id: 4, x_cm: 100, y_cm: 80, rotation, height_cm: 72.5 })),
    )
  })

  test('高さに 72.5 → 送る（位置と向きは、いまの値）', async () => {
    const server = serverWith({ rotation: 180 })
    const r = renderPanel({ type: 'item', id: 1 })
    await r.user.type(await screen.findByLabelText('床からの高さ（cm）'), '72.5')
    await r.user.click(screen.getByRole('button', { name: '高さを保存する' }))
    expect(await screen.findByText('保存しました')).toBeInTheDocument()
    expect(server.bodies('PUT /api/items/1/placement')).toEqual([{ room_id: 4, x_cm: 100, y_cm: 80, rotation: 180, height_cm: 72.5 }])
    // 保存の後も、欄は送った値（元の空に戻らない）
    expect(heightInput()).toHaveValue('72.5')
  })

  test.each([['501'], ['-1'], ['たかい'], ['72.55']])('高さに %s → 送らずに、欄に文', async (raw) => {
    const server = serverWith()
    const r = renderPanel({ type: 'item', id: 1 })
    await r.user.type(await screen.findByLabelText('床からの高さ（cm）'), raw)
    await r.user.click(screen.getByRole('button', { name: '高さを保存する' }))
    expect(heightInput()).toHaveAccessibleDescription(expect.stringContaining('高さは 0 から 500 の数（cm、小数は 1 桁まで）で入れてください'))
    expect(server.bodies('PUT /api/items/1/placement')).toEqual([])
  })

  test('高さを空にする → null を送る', async () => {
    const server = serverWith({ height_cm: 70 })
    const r = renderPanel({ type: 'item', id: 1 })
    const input = await screen.findByLabelText('床からの高さ（cm）')
    expect(input).toHaveValue('70')
    await r.user.clear(input)
    await r.user.click(screen.getByRole('button', { name: '高さを保存する' }))
    await waitFor(() => expect(server.bodies('PUT /api/items/1/placement')).toEqual([{ room_id: 4, x_cm: 100, y_cm: 80, rotation: 0, height_cm: null }]))
  })

  test('「部屋から外す」→ { room_id: null } だけを送り、パネルを閉じる。実物が消えない旨の文がある', async () => {
    const server = serverWith()
    const r = renderPanel({ type: 'item', id: 1 })
    expect(await screen.findByText('外しても、実物は消えません。結線図と結線は、そのまま残ります')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '部屋から外す' }))
    await waitFor(() => expect(r.onClose).toHaveBeenCalledTimes(1))
    expect(server.bodies('PUT /api/items/1/placement')).toEqual([{ room_id: null }])
  })
})

describe('PlanPanel（取り直した後の欄）', () => {
  const refetch = (r: ReturnType<typeof renderPanel>) => r.client.invalidateQueries({ queryKey: ['places', 1, 'graph'] })

  test('高さの欄：書き換えていなければ、取り直した新しい値を出す', async () => {
    const server = serverWith({ height_cm: 70 })
    const r = renderPanel({ type: 'item', id: 1 })
    expect(await screen.findByLabelText('床からの高さ（cm）')).toHaveValue('70')
    server.change(1, { height_cm: 90 })
    await refetch(r)
    await waitFor(() => expect(heightInput()).toHaveValue('90'))
  })

  test('高さの欄：書き換えている途中（送る前）なら、取り直しても消さない', async () => {
    const server = serverWith({ height_cm: 70 })
    const r = renderPanel({ type: 'item', id: 1 })
    const input = await screen.findByLabelText('床からの高さ（cm）')
    await r.user.clear(input)
    await r.user.type(input, '75')
    server.change(1, { height_cm: 90, rotation: 90 })
    await refetch(r)
    expect(await screen.findByText('向き：90 度')).toBeInTheDocument()
    expect(heightInput()).toHaveValue('75')
  })

  test('家具のフォーム：書き換えていない欄は新しい値、書き換えた欄はそのまま', async () => {
    let desk = furnitureOf({ id: 8, room_id: 4 })
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })], furniture: [desk] })) })
    const r = renderPanel({ type: 'furniture', id: 8 })
    const name = await screen.findByLabelText('家具の名前')
    await r.user.clear(screen.getByLabelText('幅（cm）'))
    await r.user.type(screen.getByLabelText('幅（cm）'), '100')
    desk = { ...desk, name: '作業机', width_cm: 150, depth_cm: 70 }
    await refetch(r)
    await waitFor(() => expect(name).toHaveValue('作業机'))
    expect(screen.getByLabelText('奥行き（cm）')).toHaveValue('70')
    expect(screen.getByLabelText('幅（cm）')).toHaveValue('100')
  })
})

describe('PlanPanel（家具）', () => {
  test('名前と大きさのフォームと、消す（確かめの文つき）', async () => {
    let deleted = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })], furniture: deleted ? [] : [furnitureOf({ id: 8, room_id: 4 })] })),
      'DELETE /api/furniture/8': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderPanel({ type: 'furniture', id: 8 })
    const panel = await screen.findByRole('region', { name: '選んだもの' })
    expect(within(panel).getByRole('heading', { name: '家具 机' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    // 見出しは、家具の印（読み上げ「家具」）と名前。「90 度回す」は ↻ と文字（↻ だけでは「読み込み直す」とも読めるため）
    expect(within(within(panel).getByRole('heading')).getByRole('img', { name: '家具' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: '90 度回す' })).toHaveTextContent('90 度回す')
    expect(within(panel).getByLabelText('家具の名前')).toHaveValue('机')
    await r.user.click(within(panel).getByRole('button', { name: '家具を消す' }))
    expect(within(panel).getByText('この家具を消します。上の実物は、その場所に残ります')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.click(within(panel).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.onClose).toHaveBeenCalledTimes(1))
    expect(calls.map((c) => c.key)).toContain('DELETE /api/furniture/8')
  })

  test('回す操作の失敗（422、知らない欄）は、パネルの上にまとめて出す', async () => {
    stubApi({
      'GET /api/places/1/graph': () =>
        json(graphOf({ rooms: [roomOf({ id: 4 })], items: [itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 10, plan_y_cm: 10 }), itemOf({ id: 2, definition_id: 2 })] })),
      'PUT /api/items/1/placement': () => failure(422, 'VALIDATION', { x_cm: '部屋の外に出ます' }),
    })
    const r = renderPanel({ type: 'item', id: 1 })
    await r.user.click(await screen.findByRole('button', { name: '90 度回す' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('部屋の外に出ます')
  })
})

describe('PlanPanel：つながり', () => {
  // 書斎（部屋 4）に PC（1、(100, 80)）とモニター（2、(300, 200)）。予備の PC（3）は寝室（部屋 5）、モニター（6）は置いていない。
  // PC の HDMI 出力 — ケーブル 4（150 cm）— モニターの HDMI 入力。PC の LAN — 予備の PC の LAN。モニターの USB-C — モニター 6 の USB-C
  function linkServer(cableCm: number | null = null) {
    const graph = graphOf({
      rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '寝室' })],
      furniture: [furnitureOf({ id: 8, room_id: 4 })],
      definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
      items: [
        itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }),
        itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 300, plan_y_cm: 200 }),
        itemOf({ id: 3, name: '予備の PC', room_id: 5, plan_x_cm: 10, plan_y_cm: 10 }),
        itemOf({ id: 4, definition_id: 3, cable_length_cm: cableCm }),
        itemOf({ id: 6, definition_id: 2, name: '古いモニター' }),
      ],
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
        connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
        connectionOf({ id: 3, a: { item_id: 1, port_id: 12 }, b: { item_id: 3, port_id: 12 } }),
        connectionOf({ id: 5, a: { item_id: 2, port_id: 22 }, b: { item_id: 6, port_id: 22 } }),
      ],
    })
    stubApi({ 'GET /api/places/1/graph': () => json(graph) })
  }
  const linksOf = async () => within(await screen.findByRole('region', { name: 'つながり' }))

  test('相手がこの部屋に置いてあれば距離。ケーブルが短ければ警告。別の部屋なら部屋の名前。ボタンにはならない', async () => {
    linkServer()
    renderPanel({ type: 'item', id: 1 })
    const links = await linksOf()
    const rows = links.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('HDMI 出力 → モニター — HDMI 入力')
    expect(rows[0]).toHaveTextContent('HDMI ケーブル（150 cm）')
    // (100, 80) と (300, 200) の直線 233.2 cm。ケーブルは 150 cm
    expect(rows[0]).toHaveTextContent('直線 233.2 cm')
    expect(within(rows[0]).getByText('足りないかもしれません').closest('.line-warning')).not.toBeNull()
    expect(rows[1]).toHaveTextContent('LAN → 予備の PC — LAN')
    expect(rows[1]).toHaveTextContent('寝室に置いてあります')
    expect(rows[1]).not.toHaveTextContent('直線')
    expect(links.queryByRole('button')).not.toBeInTheDocument()
  })

  test('長さが足りるケーブルには警告を出さない。置いていない相手は「置いていません」', async () => {
    linkServer(300)
    renderPanel({ type: 'item', id: 2 })
    const rows = (await linksOf()).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('HDMI 入力 → PC — HDMI 出力')
    expect(rows[0]).toHaveTextContent('直線 233.2 cm')
    expect(rows[0]).not.toHaveTextContent('足りないかもしれません')
    expect(rows[1]).toHaveTextContent('USB-C → 古いモニター — USB-C')
    expect(rows[1]).toHaveTextContent('置いていません')
  })

  const renderPicking = (selection: PlanSelection, route = '/places/1/plan/4') => {
    const onSelect = vi.fn()
    const r = renderWithProviders(
      <PlanHarness roomId={4}>
        {({ graph, plan, actions }) => <PlanPanel graph={graph} plan={plan} selection={selection} actions={actions} onClose={vi.fn()} onSelect={onSelect} />}
      </PlanHarness>,
      { route, me: signedIn },
    )
    return { ...r, onSelect }
  }

  test('onSelect を渡すと、ケーブルがはさまっている行だけがボタン。押すと、そのケーブルを伝える', async () => {
    linkServer()
    const r = renderPicking({ type: 'item', id: 1 })
    const links = await linksOf()
    expect(links.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['HDMI 出力のつながりを選ぶ: モニター'])
    await r.user.click(links.getByRole('button', { name: 'HDMI 出力のつながりを選ぶ: モニター' }))
    expect(r.onSelect).toHaveBeenCalledWith({ type: 'item', id: 4 })
  })

  test('ほかの部屋の実物の詳細：相手がこの部屋にあっても距離は出さず、居場所の文。「この部屋へ移す」とその説明', async () => {
    linkServer()
    renderPicking({ type: 'item', id: 3 })
    expect(await screen.findByRole('heading', { name: '機器 予備の PC' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    const rows = (await linksOf()).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('LAN → PC — LAN')
    expect(rows[0]).toHaveTextContent('書斎に置いてあります')
    expect(rows[0]).not.toHaveTextContent('直線')
    expect(screen.getByRole('button', { name: 'この部屋へ移す' })).toHaveAccessibleDescription('いまは寝室にあります。移すと、この部屋の真ん中に置きます')
    expect(screen.queryByRole('button', { name: '実物を消す' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '部屋から外す' })).not.toBeInTheDocument()
  })

  test('ケーブルの詳細：長さが足りれば警告は無い。「結線図で開く」は ?only= を引き継ぐ', async () => {
    linkServer(300)
    renderPicking({ type: 'item', id: 4 }, '/places/1/plan/4?only=usb')
    expect(await screen.findByRole('heading', { name: 'ケーブル HDMI ケーブル（3 m）' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '選ぶのをやめる' })).not.toBeInTheDocument()
    expect(screen.getByText('PC — モニター')).toBeInTheDocument()
    expect(screen.getByText('直線 233.2 cm')).toBeInTheDocument()
    expect(screen.queryByText('足りないかもしれません')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '結線図で開く' })).toHaveAttribute('href', '/places/1?only=usb')
    expect(screen.queryByRole('region', { name: 'つながり' })).not.toBeInTheDocument()
  })

  test('ケーブルの詳細：片方だけつながったケーブルは「（実物）— （つながっていません）」', async () => {
    stubApi({
      'GET /api/places/1/graph': () =>
        json(
          graphOf({
            rooms: [roomOf({ id: 4 })],
            definitions: [graphDefinitionOf(), cableDefinition()],
            items: [itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }), itemOf({ id: 4, definition_id: 3 })],
            connections: [connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } })],
          }),
        ),
    })
    renderPicking({ type: 'item', id: 4 })
    expect(await screen.findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
    expect(screen.getByText('PC — （つながっていません）')).toBeInTheDocument()
    expect(screen.getByText('この部屋に線がありません')).toBeInTheDocument()
  })

  test('ケーブルの詳細：相手が 2 つ以上（ケーブルどうしの鎖）なら、相手の名前を「 — 」でつなぐ', async () => {
    // PC — ケーブル 4 — ケーブル 5（延長）— モニター。どちらのケーブルも線にまとまらない
    stubApi({
      'GET /api/places/1/graph': () =>
        json(
          graphOf({
            rooms: [roomOf({ id: 4 })],
            definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
            items: [
              itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 100, plan_y_cm: 80 }),
              itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 300, plan_y_cm: 200 }),
              itemOf({ id: 4, definition_id: 3 }),
              itemOf({ id: 5, definition_id: 3, name: '延長' }),
            ],
            connections: [
              connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
              connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 5, port_id: 31 } }),
              connectionOf({ id: 3, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
            ],
          }),
        ),
    })
    renderPicking({ type: 'item', id: 4 })
    expect(await screen.findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
    expect(screen.getByText('PC — 延長')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'つながり' })).not.toBeInTheDocument()
  })

  test('ケーブルの詳細：どこにもつながっていないケーブルは「つながっていません」', async () => {
    stubApi({
      'GET /api/places/1/graph': () =>
        json(graphOf({ rooms: [roomOf({ id: 4 })], definitions: [graphDefinitionOf(), cableDefinition()], items: [itemOf({ id: 4, definition_id: 3 })], connections: [] })),
    })
    renderPicking({ type: 'item', id: 4 })
    expect(await screen.findByRole('heading', { name: 'ケーブル HDMI ケーブル（150 cm）' })).toBeInTheDocument()
    expect(screen.getByText('つながっていません')).toBeInTheDocument()
  })

  test('家具の詳細には出さない', async () => {
    linkServer()
    renderPanel({ type: 'furniture', id: 8 })
    await screen.findByRole('heading', { name: '家具 机' })
    expect(screen.queryByRole('region', { name: 'つながり' })).not.toBeInTheDocument()
  })
})
