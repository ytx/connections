import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { json, stubApi } from '../../test/definitions'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import { placeKeys } from '../api'
import { ReadOnlyContext } from '../readOnly'
import { usePanel } from '../workspace/usePanel'
import PlanEditor from './PlanEditor'
import PlanPage from './PlanPage'
import { toPlan } from './planModel'

// 読み取り専用の形（公開リンクと、通信がないとき）の配置図。図は本物（React Flow）を描く：
// 家具と実物を動かせない（矢印キーでも）、Delete で消えない、ことを、図そのもので確かめる。
// 最後に、開く・選ぶ・矢印キー・全体を収める、の後に、GET 以外の要求が 1 つも無いことを確かめる

// 書斎（部屋 1、400 × 300）に机（家具 1）。PC（実物 1）は机の上 (100, 80)、モニター（実物 2）は床 (300, 200)。
// PC とモニターは、長さ 2 m のケーブル（実物 5）でつながる（直線 233.2 cm。足りない）。
// NAS（実物 3）は、どこにも置いていない
const graph = graphOf({
  rooms: [roomOf({ id: 1 })],
  furniture: [furnitureOf({ id: 1 })],
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [
    itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 100, plan_y_cm: 80 }),
    itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 1, plan_x_cm: 300, plan_y_cm: 200 }),
    itemOf({ id: 3, definition_id: 2, name: 'NAS' }),
    itemOf({ id: 5, definition_id: 3, cable_length_cm: 200 }),
  ],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 5, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
  ],
})

// jsdom は大きさを測らないので、箱を測れるようにする（結線図の Editor.readOnly.test.tsx と同じ）
const sizes = Object.getOwnPropertyDescriptors(HTMLElement.prototype)
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      cb: ResizeObserverCallback
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb
      }
      observe(target: Element) {
        setTimeout(() => this.cb([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver))
      }
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m22: number
      constructor(transform: string) {
        const scale = transform.match(/scale\(([0-9.]+)\)/)?.[1]
        this.m22 = scale !== undefined ? Number(scale) : 1
      }
    },
  )
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(any-pointer: fine)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  Object.defineProperties(HTMLElement.prototype, {
    offsetWidth: { configurable: true, get: () => 100 },
    offsetHeight: { configurable: true, get: () => 50 },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  Object.defineProperties(HTMLElement.prototype, { offsetWidth: sizes.offsetWidth, offsetHeight: sizes.offsetHeight })
  localStorage.clear()
})

function renderReadOnly() {
  // 要求の答えは用意しない（読み取り専用で、要求を送るなら、どれも想定外。送ったことは calls に残る）
  const calls = stubApi({})
  function Page() {
    const panel = usePanel()
    return <PlanEditor graph={graph} plan={toPlan(graph, 1, null)} panel={panel} />
  }
  // 鍵の情報（/api/me）も渡さない（公開の画面は、鍵を使う API を呼ばない）
  const r = renderWithProviders(
    <ReadOnlyContext value={true}>
      <Page />
    </ReadOnlyContext>,
    { route: '/places/1/plan/1' },
  )
  // 位置の保存は、問い合わせの控えの graph から送る値を作る（控えが無いと、動いても送らない）。
  // 動いたら送られる状態にして、送らないことを確かめる
  r.client.setQueryData(placeKeys.graph(1), graph)
  return { ...r, calls }
}

const panel = () => screen.getByRole('complementary', { name: 'パネル' })
const upper = () => within(panel()).getByRole('region', { name: '一覧' })
const detail = () => within(panel()).getByRole('region', { name: '詳細' })
const selected = () => within(detail()).getByRole('region', { name: '選んだもの' })
const frame = () => screen.getByRole('region', { name: '配置図' })
const node = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)!
// 一覧の行の名前のボタン（ふつうは、その横に「置く」のボタンもある）
const rowButton = (name: RegExp) => within(upper()).getAllByRole('button', { name }).find((b) => b.classList.contains('list-select'))!

describe('PlanEditor：読み取り専用', () => {
  test('一覧・詳細・図に、変える操作を出さない。選ぶ・矢印キー・Delete・全体を収めるの後も、GET 以外の要求を 1 つも送らない', async () => {
    const r = renderReadOnly()
    const { container } = r
    // 最初の収めが済むまで待つ（自動の動きも、ここまでに起きる）
    await waitFor(() => expect(frame()).toHaveAttribute('data-fitted', 'true'))

    // 一覧：足すための入力、「置く」、「家具を足す」の節が無い。実物の行・並べ替え・家具の表はある
    expect(within(upper()).queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument()
    expect(within(upper()).queryByRole('button', { name: /置く|外す/ })).not.toBeInTheDocument()
    expect(within(upper()).queryByRole('button', { name: '家具を足す' })).not.toBeInTheDocument()
    expect(within(upper()).queryByRole('region', { name: '家具を足す' })).not.toBeInTheDocument()
    expect(rowButton(/NAS/)).toBeInTheDocument()
    expect(within(upper()).getByRole('radio', { name: '種類' })).toBeInTheDocument()
    const furnitureTable = within(upper()).getByRole('region', { name: '家具' })
    expect(within(furnitureTable).getByRole('button', { name: '机' })).toBeInTheDocument()

    // 図：家具と実物を動かせない
    expect(container.querySelectorAll('.react-flow__node-furniture, .react-flow__node-planItem')).toHaveLength(3)
    expect(container.querySelectorAll('.react-flow__node.draggable')).toHaveLength(0)

    // 実物を選ぶと、見出しの下に場所の文。つながりと直線の距離・長さの目安。フォーム・回す・外す・定義へのリンクが無い
    fireEvent.click(node(container, 'item-1'))
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: '機器 PC' })).toBeInTheDocument())
    expect(within(selected()).getByText('左から 100 cm、奥から 80 cm、0 度、高さの指定なし、机の上')).toBeInTheDocument()
    expect(within(selected()).getByText('直線 233.2 cm')).toBeInTheDocument()
    expect(within(selected()).getByText('足りないかもしれません')).toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button', { name: /回す|外す|保存|消す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('link', { name: /定義/ })).not.toBeInTheDocument()
    expect(within(selected()).getByRole('link', { name: '結線図で見る' })).toBeInTheDocument()

    // Delete・Backspace・矢印キーを押しても、箱は残り、動かない（ふつうは、矢印キーで動かし、少し待ってから位置を保存する）
    const pc = node(container, 'item-1')
    const pc0 = pc.style.transform
    pc.focus()
    fireEvent.keyDown(pc, { key: 'Delete' })
    fireEvent.keyDown(pc, { key: 'Backspace' })
    fireEvent.keyDown(pc, { key: 'ArrowRight' })
    fireEvent.keyDown(pc, { key: 'ArrowDown' })
    expect(container.querySelectorAll('.react-flow__node-furniture, .react-flow__node-planItem')).toHaveLength(3)
    expect(node(container, 'item-1').style.transform).toBe(pc0)

    // 家具を選ぶと、名前と大きさ。直すフォーム・回す・消すが無い。矢印キーでも動かない
    fireEvent.click(node(container, 'furniture-1'))
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: '家具 机' })).toBeInTheDocument())
    expect(within(selected()).getByText('大きさ：120 × 60 cm')).toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button')).not.toBeInTheDocument()
    const desk = node(container, 'furniture-1')
    const desk0 = desk.style.transform
    desk.focus()
    fireEvent.keyDown(desk, { key: 'ArrowLeft' })
    fireEvent.keyDown(desk, { key: 'Delete' })
    expect(node(container, 'furniture-1').style.transform).toBe(desk0)
    expect(node(container, 'item-1').style.transform).toBe(pc0)

    // ケーブルを一覧から選ぶと、両端・直線の距離・長さの目安（いまの計算と同じ）。長さのフォーム・定義へのリンクが無い
    fireEvent.click(rowButton(/HDMI ケーブル/))
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: 'ケーブル HDMI ケーブル（2 m）' })).toBeInTheDocument())
    expect(within(selected()).getByText('PC — モニター')).toBeInTheDocument()
    expect(within(selected()).getByText('直線 233.2 cm')).toBeInTheDocument()
    expect(within(selected()).getByText('足りないかもしれません')).toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('link', { name: /定義/ })).not.toBeInTheDocument()
    expect(within(selected()).getByRole('link', { name: '結線図で開く' })).toBeInTheDocument()

    // どこにも置いていない実物を選ぶと、「置いていません」。「この部屋に置く」が無い
    fireEvent.click(rowButton(/NAS/))
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: '機器 NAS' })).toBeInTheDocument())
    expect(within(selected()).getByText('置いていません')).toBeInTheDocument()
    expect(within(selected()).queryByRole('button', { name: /置く|移す|消す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()

    // 全体を収める（図の見え方を変えるだけ）
    fireEvent.click(screen.getByRole('button', { name: '全体を収める' }))
    // 矢印キーの保存の待ち（0.5 秒）を過ぎても、何も送らない
    await new Promise((resolve) => setTimeout(resolve, 700))

    expect(r.calls.filter((c) => !c.key.startsWith('GET '))).toEqual([])
    // 鍵を使う /api/me も呼ばない
    expect(r.calls.filter((c) => c.key.includes('/api/me'))).toEqual([])
  })

  test('部屋が 1 つも無い場所：「部屋を作る」を出さず、「部屋は、まだありません」だけ', async () => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ rooms: [] })) })
    renderWithProviders(
      <ReadOnlyContext value={true}>
        <Routes>
          <Route path="/places/:id/plan" element={<PlanPage />} />
        </Routes>
      </ReadOnlyContext>,
      { route: '/places/1/plan' },
    )
    expect(await screen.findByText('部屋は、まだありません')).toBeInTheDocument()
    expect(screen.queryByText('まだありません')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '部屋を作る' })).not.toBeInTheDocument()
    expect(calls.filter((c) => !c.key.startsWith('GET '))).toEqual([])
  })
})
