import { screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { beforeAll, describe, expect, test } from 'vitest'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { Graph } from '../types'
import PlanPage from './PlanPage'
import { rememberDeleted } from '../../app/lastOpened'

beforeAll(() => {
  // jsdom には ResizeObserver が無い（配置図の React Flow が、箱の大きさを測るのに使う）
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

const renderAt = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id" element={<h1>結線図のページ</h1>} />
      <Route path="/places/:id/plan" element={<PlanPage />} />
      <Route path="/places/:id/plan/:roomId" element={<PlanPage />} />
    </Routes>,
    { route, me: signedIn },
  )

const twoRooms = () => graphOf({ rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間', width_cm: 500, depth_cm: 350 })] })

const roomButton = () => screen.getByRole('button', { name: /^部屋を選ぶ/ })
// 帯の部屋のメニューを開いて、部屋のリンクを返す（閉じるときは Esc）
async function roomLinks(r: { user: { click: (e: Element) => Promise<void> } }) {
  if (roomButton().getAttribute('aria-expanded') !== 'true') await r.user.click(roomButton())
  return within(screen.getByRole('list', { name: '部屋を選ぶ' })).getAllByRole('link')
}
async function chooseRoom(r: { user: { click: (e: Element) => Promise<void> } }, name: string) {
  const link = (await roomLinks(r)).find((l) => l.textContent === name)
  if (!link) throw new Error(`部屋のリンクがありません: ${name}`)
  await r.user.click(link)
}
const sidePanel = () => screen.getByRole('complementary', { name: 'パネル' })
const tab = (name: string) => within(sidePanel()).getByRole('tab', { name })
const shownTab = () => within(sidePanel()).getByRole('tabpanel')
// 左のパネルのタブを開く
async function openTab(r: { user: { click: (e: Element) => Promise<void> } }, name: string) {
  await r.user.click(tab(name))
  expect(tab(name)).toHaveAttribute('aria-selected', 'true')
}

describe('PlanPage', () => {
  test('部屋が 0 → 図の枠に「部屋がありません」。「管理」のタブが開いていて、作るフォーム。帯の「配置図」に aria-current。部屋のメニューは出ない', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graphOf()) })
    const r = renderAt('/places/1/plan')
    expect(await screen.findByRole('heading', { name: '自宅' })).toBeInTheDocument()
    expect(screen.getByText('部屋がありません')).toBeInTheDocument()
    await waitFor(() => expect(tab('管理')).toHaveAttribute('aria-selected', 'true'))
    expect(within(shownTab()).getByRole('button', { name: '部屋を作る' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '配置図' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('button', { name: /^部屋を選ぶ/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '結線図' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/1')
    expect(r.path()).toBe('/places/1/plan')
  })

  test('部屋を作る → 送って、その部屋へ移る', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? graphOf() : graphOf({ rooms: [roomOf({ id: 4 })] })),
      'POST /api/places/1/rooms': () => json({ room: roomOf({ id: 4 }) }, 201),
    })
    const r = renderAt('/places/1/plan')
    await r.user.type(await screen.findByLabelText('部屋の名前'), '書斎')
    await r.user.type(screen.getByLabelText('幅（cm）'), '400')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/4'))
    expect(calls.find((c) => c.key === 'POST /api/places/1/rooms')?.body).toEqual({ name: '書斎', width_cm: 400, depth_cm: 300 })
    expect(await screen.findByRole('heading', { name: '書斎　400 × 300 cm' })).toBeInTheDocument()
  })

  test(':roomId が無ければ、最初の部屋へ移る', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoRooms()) })
    const r = renderAt('/places/1/plan')
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/4'))
    expect(await screen.findByRole('heading', { name: '書斎　400 × 300 cm' })).toBeInTheDocument()
  })

  test('部屋が 2 つ → 帯の「配置図」の選びに 2 つ、いまの部屋が選ばれている。「選択」には部屋の名前と大きさ。選ぶと移る', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoRooms()) })
    const r = renderAt('/places/1/plan/5')
    expect(await screen.findByRole('heading', { name: '居間　500 × 350 cm' })).toBeInTheDocument()
    expect(tab('選択')).toHaveAttribute('aria-selected', 'true')
    expect(roomButton()).toHaveTextContent('居間')
    expect((await roomLinks(r)).map((l) => l.textContent)).toEqual(['書斎', '居間'])
    await r.user.keyboard('{Escape}')
    expect(screen.getByRole('region', { name: '配置図' })).toBeInTheDocument()
    await openTab(r, '一覧')
    expect(within(shownTab()).getByText('まだ何も置いていません')).toBeInTheDocument()
    await chooseRoom(r, '書斎')
    expect(r.path()).toBe('/places/1/plan/4')
    expect(await within(shownTab()).findByText('まだ何も置いていません')).toBeInTheDocument()
    expect(roomButton()).toHaveTextContent('書斎')
  })

  test('名前と大きさを変える → 送って、見出しが変わる。フォーカスは「名前と大きさを変える」へ戻る', async () => {
    const saved = roomOf({ id: 4, name: '仕事部屋', width_cm: 450, depth_cm: 300 })
    let done = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(done ? graphOf({ rooms: [saved, twoRooms().rooms[1]] }) : twoRooms()),
      'PUT /api/rooms/4': () => {
        done = true
        return json({ room: saved })
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '名前と大きさを変える' }))
    expect(screen.getByLabelText('部屋の名前')).toHaveFocus()
    await r.user.clear(screen.getByLabelText('部屋の名前'))
    await r.user.type(screen.getByLabelText('部屋の名前'), '仕事部屋')
    await r.user.clear(screen.getByLabelText('幅（cm）'))
    await r.user.type(screen.getByLabelText('幅（cm）'), '450')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('heading', { name: '仕事部屋　450 × 300 cm' })).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/rooms/4')?.body).toEqual({ name: '仕事部屋', width_cm: 450, depth_cm: 300 })
    expect(screen.getByRole('button', { name: '名前と大きさを変える' })).toHaveFocus()
    expect(roomButton()).toHaveTextContent('仕事部屋')
  })

  test('部屋を縮めて、中のものがはみ出す（422）→ 欄に文。フォームは開いたまま', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(twoRooms()),
      'PUT /api/rooms/4': () => failure(422, 'VALIDATION', { depth_cm: '中のものが、はみ出します' }),
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '名前と大きさを変える' }))
    await r.user.clear(screen.getByLabelText('奥行き（cm）'))
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '60')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByText('中のものが、はみ出します')).toBeInTheDocument()
    expect(screen.getByLabelText('奥行き（cm）')).toHaveAccessibleDescription('中のものが、はみ出します')
  })

  test('部屋を足す → 2 つ目を作って、その部屋へ移る', async () => {
    const created = roomOf({ id: 6, name: '寝室', width_cm: 300, depth_cm: 300 })
    let done = false
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: done ? [roomOf({ id: 4 }), created] : [roomOf({ id: 4 })] })),
      'POST /api/places/1/rooms': () => {
        done = true
        return json({ room: created }, 201)
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '部屋を足す' }))
    expect(screen.getByLabelText('部屋の名前')).toHaveFocus()
    await r.user.type(screen.getByLabelText('部屋の名前'), '寝室')
    await r.user.type(screen.getByLabelText('幅（cm）'), '300')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/6'))
    expect(await screen.findByRole('heading', { name: '寝室　300 × 300 cm' })).toBeInTheDocument()
    expect(await roomLinks(r)).toHaveLength(2)
  })

  test('消す（確かめの文つき）→ 残った部屋へ移る。家具は消え、置いてあった実物は「置いていない」に戻る', async () => {
    const graph: Graph = graphOf({
      rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間' })],
      furniture: [furnitureOf({ id: 8, room_id: 4 }), furnitureOf({ id: 9, room_id: 5 })],
      items: [itemOf({ room_id: 4, plan_x_cm: 100, plan_y_cm: 100 }), itemOf({ id: 2, definition_id: 2, room_id: 5, plan_x_cm: 50, plan_y_cm: 50 })],
    })
    let deleted = false
    const calls = stubApi({
      // 消した後の取り直しは、サーバと同じく、部屋 4 と家具 8 が無く、実物 1 は置いていない
      'GET /api/places/1/graph': () => json(deleted ? { ...graph, rooms: [graph.rooms[1]], furniture: [graph.furniture[1]], items: [itemOf(), graph.items[1]] } : graph),
      'DELETE /api/rooms/4': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '部屋を消す' }))
    expect(screen.getByText('部屋を消すと、家具も消えます。置いてある実物は、置いていない状態に戻ります（実物と結線は残ります）')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5'))
    expect(calls.map((c) => c.key)).toContain('DELETE /api/rooms/4')
    expect(await screen.findByRole('heading', { name: '居間　400 × 300 cm' })).toBeInTheDocument()
    const cached = r.client.getQueryData<Graph>(['places', 1, 'graph'])
    expect(cached?.rooms.map((x) => x.id)).toEqual([5])
    expect(cached?.furniture.map((x) => x.id)).toEqual([9])
    expect(cached?.items.find((i) => i.id === 1)).toMatchObject({ room_id: null, plan_x_cm: null, plan_y_cm: null, rotation: 0, height_cm: null })
  })

  test('消すのをやめる → フォーカスは「部屋を消す」へ戻り、何も送らない', async () => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => json(twoRooms()) })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '部屋を消す' }))
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.getByRole('button', { name: '部屋を消す' })).toHaveFocus()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
  })

  test('最後の 1 つを消す → 配置図の入口へ（作るフォーム）', async () => {
    let deleted = false
    stubApi({
      'GET /api/places/1/graph': () => json(deleted ? graphOf() : graphOf({ rooms: [roomOf({ id: 4 })] })),
      'DELETE /api/rooms/4': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = renderAt('/places/1/plan/4')
    await screen.findByRole('region', { name: '配置図' })
    await openTab(r, '管理')
    await r.user.click(screen.getByRole('button', { name: '部屋を消す' }))
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan'))
    expect(await screen.findByText('部屋がありません')).toBeInTheDocument()
    expect(within(shownTab()).getByRole('button', { name: '部屋を作る' })).toBeVisible()
  })

  test('この画面で消した場所の 404 は、「見つかりません」を出さずに、入口（/）へ置き換えで移る。ほかの 404 は、これまでどおり', async () => {
    stubApi({
      'GET /api/places/87/graph': () => failure(404, 'NOT_FOUND'),
      'GET /api/places/88/graph': () => failure(404, 'NOT_FOUND'),
    })
    rememberDeleted(87)
    const r = renderWithProviders(
      <Routes>
        <Route path="/" element={<p>入口</p>} />
        <Route path="/places/:id/plan" element={<PlanPage />} />
      </Routes>,
      { route: '/places/87/plan', me: signedIn },
    )
    expect(await screen.findByText('入口')).toBeInTheDocument()
    expect(r.path()).toBe('/')
    r.unmount()
    renderAt('/places/88/plan')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
  })

  test('部屋を作る途中で、場所が別の画面で消されていた（404）→ 取り直して「場所が見つかりません」', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => (gone ? failure(404, 'NOT_FOUND') : json(graphOf())),
      'POST /api/places/1/rooms': () => {
        gone = true
        return failure(404, 'NOT_FOUND')
      },
    })
    const r = renderAt('/places/1/plan')
    await r.user.type(await screen.findByLabelText('部屋の名前'), '書斎')
    await r.user.type(screen.getByLabelText('幅（cm）'), '400')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
  })

  test('無い部屋の id → 「部屋が見つかりません」と、配置図の入口へのリンク', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoRooms()) })
    const r = renderAt('/places/1/plan/99')
    expect(await screen.findByRole('heading', { name: '部屋が見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '配置図' })).toHaveAttribute('aria-current', 'page')
    expect(roomButton()).toHaveTextContent('部屋を選ぶ')
    await r.user.click(screen.getByRole('link', { name: '配置図の入口へ' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/4'))
  })

  test('数でない部屋の id も「部屋が見つかりません」', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoRooms()) })
    renderAt('/places/1/plan/abc')
    expect(await screen.findByRole('heading', { name: '部屋が見つかりません' })).toBeInTheDocument()
  })

  test('場所が 404 → 「場所が見つかりません」', async () => {
    stubApi({ 'GET /api/places/9/graph': () => failure(404, 'NOT_FOUND') })
    renderAt('/places/9/plan')
    expect(await screen.findByRole('heading', { name: '場所が見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '場所の一覧へ' })).toHaveAttribute('href', '/places')
  })

  test('通信の失敗は、やり直せる', async () => {
    let n = 0
    stubApi({ 'GET /api/places/1/graph': () => (++n === 1 ? failure(500, 'SERVER_ERROR') : json(twoRooms())) })
    const r = renderAt('/places/1/plan/4')
    const alert = await screen.findByRole('alert')
    await r.user.click(within(alert).getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByRole('heading', { name: '書斎　400 × 300 cm' })).toBeInTheDocument()
  })

  describe('種類で絞る（?only=）', () => {
    // PC（0, 0）とモニター（300, 400）を HDMI ケーブル 150 cm（足りない）で、PC と PC 3（600, 0）を LAN で直接
    const filtered = () =>
      graphOf({
        rooms: [roomOf({ id: 4, width_cm: 1000, depth_cm: 1000 })],
        definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
        items: [
          itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 0, plan_y_cm: 0 }),
          itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 4, plan_x_cm: 300, plan_y_cm: 400 }),
          itemOf({ id: 3, name: 'PC 3', room_id: 4, plan_x_cm: 600, plan_y_cm: 0 }),
          itemOf({ id: 5, definition_id: 3 }),
        ],
        connections: [
          connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 5, port_id: 31 } }),
          connectionOf({ id: 2, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
          connectionOf({ id: 3, a: { item_id: 1, port_id: 12 }, b: { item_id: 3, port_id: 12 } }),
        ],
      })

    test('入口（/plan?only=network）から最初の部屋へ移っても絞ったまま。「一覧」は、出ている線と距離だけ。「足りない」も出ない', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1/plan?only=network')
      await screen.findByRole('region', { name: '配置図' })
      expect(r.path()).toBe('/places/1/plan/4?only=network')
      expect(screen.getByRole('button', { name: /^種類で絞る/ })).toHaveTextContent('ネットワーク')
      expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('href', '/places/1?only=network')
      await openTab(r, '一覧')
      expect(within(shownTab()).getByText('ネットワークだけを表示しています')).toBeVisible()
      const cables = within(shownTab()).getByRole('heading', { name: 'ケーブル' }).parentElement!
      expect(within(cables).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['PC — PC 3：ケーブルをはさまない、直線 6 m'])
      expect(within(shownTab()).queryByText('足りないかもしれません')).not.toBeInTheDocument()
      // 置いてあるものは、どれも残る
      expect(within(within(shownTab()).getByRole('heading', { name: '置いてあるもの' }).parentElement!).getAllByRole('listitem')).toHaveLength(3)
    })

    test('線が 1 本も残らない絞り方では、「ケーブル」と「別の部屋へ」に「この絞り込みの結線はありません」', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1/plan/4?only=audio')
      await screen.findByRole('region', { name: '配置図' })
      await openTab(r, '一覧')
      expect(within(shownTab()).getAllByText('この絞り込みの結線はありません')).toHaveLength(2)
      expect(within(shownTab()).queryByText('ありません', { exact: true })).not.toBeInTheDocument()
    })

    test('映像に絞ると、ケーブルの線と「足りない」。「すべて表示する」で、すべての線に戻る', async () => {
      stubApi({ 'GET /api/places/1/graph': () => json(filtered()) })
      const r = renderAt('/places/1/plan/4?only=video')
      await screen.findByRole('region', { name: '配置図' })
      await openTab(r, '一覧')
      const cables = () => within(within(shownTab()).getByRole('heading', { name: 'ケーブル' }).parentElement!).getAllByRole('listitem')
      expect(cables()).toHaveLength(1)
      expect(within(shownTab()).getByText('足りないかもしれません')).toBeInTheDocument()
      await r.user.click(within(shownTab()).getByRole('link', { name: 'すべて表示する' }))
      expect(r.path()).toBe('/places/1/plan/4')
      expect(cables()).toHaveLength(2)
      expect(within(shownTab()).queryByText(/だけを表示しています/)).not.toBeInTheDocument()
    })
  })
})
