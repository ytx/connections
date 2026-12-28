import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { stubApi } from '../../test/definitions'
import { cableDefinition, connectionOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, onDiagram } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import { ReadOnlyContext } from '../readOnly'
import { usePanel } from '../workspace/usePanel'
import FrameOnly, { EmptyFrame } from '../workspace/FrameOnly'
import Editor from './Editor'
import { narrow, toDiagram } from './model'

// 読み取り専用の形（公開リンクと、通信がないとき）。図は本物（React Flow）を描く：
// 箱を動かせない、線を引けない・挿し直せない、線のハンドルが無い、ことを、図そのもので確かめる。
// 最後に、描く・選ぶ・全体を収める、の後に、GET 以外の要求が 1 つも無いことを確かめる

// PC（0, 0）− ケーブル 4 − モニター（300, 200）の線 k4（1 度折れる。縦の線分がある）と、
// PC の LAN − モニターの USB-C の直接の線 c9。どちらの線も、ずれ 24（ふつうなら「線の位置を戻す」が出る）
const graph = graphOf({
  definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
  items: [itemOf(), itemOf({ id: 2, definition_id: 2 }), itemOf({ id: 4, definition_id: 3 })],
  connections: [
    connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 4, port_id: 31 } }),
    connectionOf({ id: 2, a: { item_id: 4, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
    connectionOf({ id: 9, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } }),
  ],
  diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 200), onDiagram(4, 150, 100)],
  diagram_lines: [
    { diagram_id: 1, connection_id: 1, dx: 24 },
    { diagram_id: 1, connection_id: 2, dx: 24 },
    { diagram_id: 1, connection_id: 9, dx: 24 },
  ],
})

// jsdom は大きさを測らないので、箱を測れるようにする（Diagram.test.tsx の measurable と同じ）。
// マウスなどがある端末にする（ふつうなら、選んだ線の両端に、掴む所が出る）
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
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0 }) })
})
afterEach(() => {
  vi.unstubAllGlobals()
  Object.defineProperties(HTMLElement.prototype, { offsetWidth: sizes.offsetWidth, offsetHeight: sizes.offsetHeight })
  delete (SVGElement.prototype as { getBBox?: unknown }).getBBox
  localStorage.clear()
})

function renderReadOnly() {
  // 要求の答えは用意しない（読み取り専用で、要求を送るなら、どれも想定外。送ったことは calls に残る）
  const calls = stubApi({})
  const onMove = vi.fn()
  const refresh = vi.fn()
  const recheck = vi.fn()
  function Page() {
    const panel = usePanel()
    const whole = toDiagram(graph, 1)
    const { boxes, lines, stubs } = narrow(whole, null)
    return (
      <Editor
        graph={graph}
        diagram={graph.diagrams[0]}
        boxes={boxes}
        lines={lines}
        stubs={stubs}
        whole={whole}
        only={null}
        onMove={onMove}
        refresh={refresh}
        recheck={recheck}
        panel={panel}
      />
    )
  }
  // 鍵の情報（/api/me）も渡さない（公開の画面は、鍵を使う API を呼ばない）
  const r = renderWithProviders(
    <ReadOnlyContext value={true}>
      <Page />
    </ReadOnlyContext>,
    { route: '/places/1/diagrams/1' },
  )
  return { ...r, calls, onMove, refresh, recheck }
}

const panel = () => screen.getByRole('complementary', { name: 'パネル' })
const upper = () => within(panel()).getByRole('region', { name: '一覧' })
const detail = () => within(panel()).getByRole('region', { name: '詳細' })
const selected = () => within(detail()).getByRole('region', { name: '選んだもの' })
const frame = () => screen.getByRole('region', { name: '結線図' })
const node = (container: HTMLElement, itemId: number) => container.querySelector<HTMLElement>(`.react-flow__node[data-id="item-${itemId}"]`)!
const edge = (container: HTMLElement, key: string) => container.querySelector<HTMLElement>(`.react-flow__edge[data-id="${key}"]`)!

describe('Editor：読み取り専用', () => {
  test('一覧・詳細・図に、変える操作を出さない。選ぶ・全体を収める・Delete キーの後も、GET 以外の要求を 1 つも送らない', async () => {
    const r = renderReadOnly()
    const { container } = r
    // 最初の収めが済むまで待つ（自動の動きも、ここまでに起きる）
    await waitFor(() => expect(frame()).toHaveAttribute('data-fitted', 'true'))

    // 一覧：足すための入力が無い。行の「載せる」のボタンが無い。行（実物）と並べ替えはある
    expect(within(upper()).queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument()
    expect(within(upper()).queryByRole('button', { name: /この図に載せる|外す/ })).not.toBeInTheDocument()
    expect(within(upper()).getByRole('button', { name: /パソコン/ })).toBeInTheDocument()
    expect(within(upper()).getByRole('radio', { name: '種類' })).toBeInTheDocument()

    // 図：箱を動かせない、端子から引けない
    expect(container.querySelectorAll('.react-flow__node')).toHaveLength(2)
    expect(container.querySelectorAll('.react-flow__node.draggable')).toHaveLength(0)
    expect(container.querySelectorAll('.react-flow__handle.connectable, .react-flow__handle.connectablestart')).toHaveLength(0)

    // 箱を選ぶと、詳細に名前と型番と端子（つながり）が出る。フォーム・消す・ケーブルを替える・定義へのリンク・図から外すが無い
    fireEvent.click(node(container, 1))
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: '機器 メーカー PC-1 パソコン' })).toBeInTheDocument())
    expect(within(selected()).getByRole('heading', { name: 'つながり' })).toBeInTheDocument()
    expect(within(selected()).getByText(/^HDMI 出力 → .*モニター — HDMI 入力$/)).toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button', { name: /消す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button', { name: /ケーブルを替える/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button', { name: /外す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('link', { name: '定義を見る' })).not.toBeInTheDocument()

    // Delete キーを押しても、何も起きない（箱は図に残り、要求も送らない）
    fireEvent.keyDown(node(container, 1), { key: 'Delete' })
    fireEvent.keyDown(node(container, 1), { key: 'Backspace' })
    // 矢印キーでも動かない（ふつうは、少し待ってから位置を保存する）
    fireEvent.keyDown(node(container, 1), { key: 'ArrowRight' })
    expect(container.querySelectorAll('.react-flow__node')).toHaveLength(2)

    // ケーブルの線を選ぶと、両端が出る。「外す」「挿し直す」「線の位置を戻す」、長さのフォームが無い。線のハンドルと掴む所が無い
    fireEvent.click(edge(container, 'k4'))
    await waitFor(() => expect(within(selected()).getByRole('list', { name: '両端' })).toBeInTheDocument())
    const ends = within(selected()).getByRole('list', { name: '両端' })
    expect(within(ends).getAllByRole('listitem')).toHaveLength(2)
    expect(within(selected()).queryByRole('button', { name: /挿し直す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('button', { name: /外す|消す|ケーブルを替える|直接つなぐに変える|線の位置を戻す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: '線の位置' })).not.toBeInTheDocument()
    expect(container.querySelectorAll('.line-grab, .react-flow__edgeupdater')).toHaveLength(0)

    // 直接の線を選んでも、両端だけ（「挿し直す」「ケーブルをはさむ」「線を消す」「線の位置を戻す」が無い）
    fireEvent.click(edge(container, 'c9'))
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: '直接の線' })).toBeInTheDocument())
    expect(within(selected()).getByRole('list', { name: '両端' })).toBeInTheDocument()
    expect(within(selected()).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: '線の位置' })).not.toBeInTheDocument()

    // 全体を収める（図の見え方を変えるだけ）
    fireEvent.click(screen.getByRole('button', { name: '全体を収める' }))
    // 矢印キーの保存の待ち（0.5 秒）を過ぎても、何も送らない
    await new Promise((resolve) => setTimeout(resolve, 700))

    expect(r.onMove).not.toHaveBeenCalled()
    expect(r.refresh).not.toHaveBeenCalled()
    expect(r.calls.filter((c) => !c.key.startsWith('GET '))).toEqual([])
    // 鍵を使う /api/me も呼ばない
    expect(r.calls.filter((c) => c.key.includes('/api/me'))).toEqual([])
  })

  test('箱の無い実物を一覧から選んでも、「この図に載せる」と、変える操作を出さない', async () => {
    const off = { ...graph, diagram_items: [onDiagram(1, 0, 0), onDiagram(4, 150, 100)] }
    const calls = stubApi({})
    function Page() {
      const panel = usePanel()
      const whole = toDiagram(off, 1)
      const { boxes, lines, stubs } = narrow(whole, null)
      return (
        <Editor graph={off} diagram={off.diagrams[0]} boxes={boxes} lines={lines} stubs={stubs} whole={whole} only={null} onMove={vi.fn()} refresh={vi.fn()} recheck={vi.fn()} panel={panel} />
      )
    }
    const r = renderWithProviders(
      <ReadOnlyContext value={true}>
        <Page />
      </ReadOnlyContext>,
      { route: '/places/1/diagrams/1' },
    )
    // 行の名前のボタン（ふつうは、その横に「載せる」のボタンもある）
    await r.user.click(within(upper()).getAllByRole('button', { name: /モニター/ }).find((b) => b.classList.contains('list-select'))!)
    await waitFor(() => expect(within(selected()).getByRole('heading', { level: 2, name: /モニター/ })).toBeInTheDocument())
    expect(within(selected()).queryByRole('button', { name: /この図に載せる|消す/ })).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(selected()).queryByRole('link', { name: '定義を見る' })).not.toBeInTheDocument()
    // 相手の印（PC の端子の横の「モニター」）を選んでも、「この図に載せる」は出さない。相手が載っている図へのリンクは出す
    fireEvent.click(screen.getAllByRole('button', { name: /モニター/ }).find((b) => b.classList.contains('item-stub'))!)
    await waitFor(() => expect(within(detail()).getByRole('heading', { name: '相手が載っている結線図' })).toBeInTheDocument())
    expect(within(detail()).queryByRole('button', { name: 'この図に載せる' })).not.toBeInTheDocument()
    expect(calls.filter((c) => !c.key.startsWith('GET '))).toEqual([])
  })

  test('図が 1 枚も無い場所：「結線図を作る」を出さず、「結線図は、まだありません」だけ', () => {
    stubApi({})
    const empty = graphOf({ diagrams: [], diagram_items: [] })
    function Page() {
      const panel = usePanel()
      return (
        <FrameOnly graph={empty} current="diagram" panel={panel} notice={null} noticeLabel="結線図の知らせ">
          <EmptyFrame createLabel="結線図を作る" readOnlyText="結線図は、まだありません" />
        </FrameOnly>
      )
    }
    renderWithProviders(
      <ReadOnlyContext value={true}>
        <Page />
      </ReadOnlyContext>,
      { route: '/places/1' },
    )
    expect(screen.getByText('結線図は、まだありません')).toBeInTheDocument()
    expect(screen.queryByText('まだありません')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '結線図を作る' })).not.toBeInTheDocument()
  })
})
