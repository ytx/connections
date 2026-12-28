import { fireEvent, render } from '@testing-library/react'
import type { SetStateAction } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectionOf, graphDefinitionOf, graphOf, monitorDefinition, onDiagram } from '../../test/places'
import Diagram from './Diagram'
import { toDiagram, type Selection } from './model'

beforeAll(() => {
  // jsdom には ResizeObserver が無い（React Flow が箱の大きさを測るのに使う）
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

// PC の HDMI 出力 − モニターの HDMI 入力を、直接つないだ図（線 c9）
const content = toDiagram(graphOf({ connections: [connectionOf({ id: 9 })] }), 1)

// onSelectionChange に渡された値を、はじめの選択から順に当てた結果（いまの値から決める関数も、当てる）
function resultOf(fn: ReturnType<typeof vi.fn>, start: Selection | null): Selection | null {
  return fn.mock.calls.reduce<Selection | null>((current, [arg]) => {
    const next = arg as SetStateAction<Selection | null>
    return typeof next === 'function' ? next(current) : next
  }, start)
}

function renderDiagram(selection: Selection | null, shown = content) {
  const onSelectionChange = vi.fn()
  const r = render(
    <div style={{ width: 800, height: 600 }}>
      <Diagram
        boxes={shown.boxes}
        lines={shown.lines}
        stubs={shown.stubs}
        onMove={() => {}}
        selection={selection}
        onSelectionChange={onSelectionChange}
        onConnect={() => {}}
        onReplug={() => {}}
        connectable
        viewRef={{ current: null }}
        reveal={null}
        onRevealed={() => {}}
      />
    </div>,
  )
  const pane = r.container.querySelector<HTMLElement>('.react-flow__pane')!
  return { ...r, onSelectionChange, pane }
}

describe('Diagram', () => {
  // 図の空いた所を押したら、何を選んでいても、選ぶのをやめる（設計書 5.15。詳細の「選ぶのをやめる」のボタンの代わり）
  test.each<[string, Selection | null]>([
    ['箱', { type: 'item', itemId: 1 }],
    ['線', { type: 'line', key: 'c9' }],
    ['相手の印', { type: 'stub', key: 's1' }],
    // 箱の無い実物（一覧の「この図に無い」行）を選んでいるとき、図には null が渡る
    ['箱の無い実物（図には null）', null],
  ])('空いた所を押すと、選ぶのをやめる（%s）', (_name, selection) => {
    const { pane, onSelectionChange } = renderDiagram(selection)
    fireEvent.click(pane)
    expect(onSelectionChange).toHaveBeenCalled()
    // 箱の無い実物は、ページの側では選ばれている（図には null）
    expect(resultOf(onSelectionChange, selection ?? { type: 'item', itemId: 99 })).toBeNull()
  })

  // つなぎ始めた後の Esc を図の外へ伝えないこと（onKeyDownCapture）は、jsdom では線を引く途中を起こせないので、e2e で確かめる
  test('つないでいないときの Esc は、document へ伝わる（ページが、選ぶのをやめる）', () => {
    const { container } = renderDiagram({ type: 'item', itemId: 1 })
    const monitor = container.querySelector<HTMLElement>('.react-flow__node[data-id="item-2"]')!
    const seen = vi.fn()
    document.addEventListener('keydown', seen)
    monitor.focus()
    fireEvent.keyDown(monitor, { key: 'Escape' })
    document.removeEventListener('keydown', seen)
    expect(seen).toHaveBeenCalledTimes(1)
  })
})

describe('Diagram：線の端の掴む所（細かく指せる道具があるときだけ）', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  // (any-pointer: fine) の答えを決める（ほかの問い合わせは偽）
  const finePointer = (fine: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(any-pointer: fine)' ? fine : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  const handleOf = (container: HTMLElement, node: string, port: string) =>
    container.querySelector<HTMLElement>(`.react-flow__handle[data-nodeid="${node}"][data-handleid="${port}"]`)!

  test('マウスなどがあれば、選んでいる線の両端の端子は「掴む所の端」（port-grabbed）。選んでいない線の端は、ふつう', () => {
    finePointer(true)
    const { container, unmount } = renderDiagram({ type: 'line', key: 'c9' })
    expect(handleOf(container, 'item-1', 'port-11')).toHaveClass('port-grabbed')
    expect(handleOf(container, 'item-2', 'port-21')).toHaveClass('port-grabbed')
    unmount()
    // 箱を選んでいる（線 c9 は選んでいない）：線の端の端子は、つながった端子（port-taken）のまま、掴む所の端にしない
    const other = renderDiagram({ type: 'item', itemId: 1 })
    expect(handleOf(other.container, 'item-1', 'port-11')).toHaveClass('port-taken')
    expect(handleOf(other.container, 'item-1', 'port-11')).not.toHaveClass('port-grabbed')
    expect(handleOf(other.container, 'item-2', 'port-21')).not.toHaveClass('port-grabbed')
  })

  test('指だけの端末（any-pointer: fine が偽）では、選んでいる線にも、掴む所を出さない', () => {
    finePointer(false)
    const { container } = renderDiagram({ type: 'line', key: 'c9' })
    expect(handleOf(container, 'item-1', 'port-11')).not.toHaveClass('port-grabbed')
    expect(handleOf(container, 'item-2', 'port-21')).not.toHaveClass('port-grabbed')
    expect(container.querySelectorAll('.react-flow__edgeupdater, .line-grab')).toHaveLength(0)
  })
})

describe('Diagram：重なる線を、自動でずらす', () => {
  // jsdom は大きさを測らないので、React Flow の手引き（Testing）にならい、箱を測れるようにする：
  // ResizeObserver は見張り始めると知らせ、要素の大きさは 100 × 50。端子の位置は測れない（どれも箱の左上）。
  // 差し替えはテストごとに戻される（vite.config.ts の unstubGlobals）ので、beforeEach で差し替える
  const sizes = Object.getOwnPropertyDescriptors(HTMLElement.prototype)
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        cb: ResizeObserverCallback
        constructor(cb: ResizeObserverCallback) {
          this.cb = cb
        }
        // 本物と同じく、後で知らせる（すぐ知らせると、React Flow が図の要素をまだ持っていない）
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
    Object.defineProperties(HTMLElement.prototype, {
      offsetWidth: { configurable: true, get: () => 100 },
      offsetHeight: { configurable: true, get: () => 50 },
    })
    // 収め直し（useDiagramView）が、線の path の範囲を測る
    Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0 }) })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Object.defineProperties(HTMLElement.prototype, { offsetWidth: sizes.offsetWidth, offsetHeight: sizes.offsetHeight })
    delete (SVGElement.prototype as { getBBox?: unknown }).getBBox
  })

  test('同じ 2 つの箱の間の、反対側の端子どうしの線 2 本は、違う x の縦の線分を持つ', async () => {
    // PC の出力 11、13 → モニターの入力 21、23（どれも、出力は右、入力は左の端子）。モニターは右下
    const pc = graphDefinitionOf()
    const monitor = monitorDefinition()
    pc.ports.push({ ...pc.ports[0], id: 13, port_key: '0013abcdefabcdef', label: 'HDMI 出力 2' })
    monitor.ports.push({ ...monitor.ports[0], id: 23, port_key: '0023abcdefabcdef', label: 'HDMI 入力 2' })
    const two = toDiagram(
      graphOf({
        definitions: [pc, monitor],
        connections: [connectionOf({ id: 9 }), connectionOf({ id: 10, a: { item_id: 1, port_id: 13 }, b: { item_id: 2, port_id: 23 } })],
        diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, 200)],
      }),
      1,
    )
    const { container } = renderDiagram(null, two)
    const verticalXs = async () => {
      // 縦の線分の x（path の L の前後で x が同じ所）
      const paths = await vi.waitFor(() => {
        const found = [...container.querySelectorAll('.react-flow__edge-path')].map((p) => p.getAttribute('d') ?? '')
        expect(found).toHaveLength(2)
        return found
      })
      return paths.map((d) => {
        const nums = [...d.matchAll(/-?[0-9.]+/g)].map((m) => Number(m[0]))
        const pts: [number, number][] = []
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]])
        const xs = pts.filter((p, i) => i > 0 && p[0] === pts[i - 1][0] && p[1] !== pts[i - 1][1]).map((p) => p[0])
        expect(xs.length).toBeGreaterThan(0)
        return xs[0]
      })
    }
    const xs = await verticalXs()
    expect(xs[0]).not.toBe(xs[1])
    expect(Math.abs(xs[0] - xs[1])).toBe(8)
  })
})
