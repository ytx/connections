import { act, fireEvent, render, screen } from '@testing-library/react'
import type { SetStateAction } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectionOf, graphDefinitionOf, graphOf, monitorDefinition, onDiagram } from '../../test/places'
import Diagram, { type DiagramProps } from './Diagram'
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

function renderDiagram(selection: Selection | null, shown = content, extra: Partial<DiagramProps> = {}) {
  const onSelectionChange = vi.fn()
  const ui = (s: typeof shown) => (
    <div style={{ width: 800, height: 600 }}>
      <Diagram
        boxes={s.boxes}
        lines={s.lines}
        stubs={s.stubs}
        onMove={() => {}}
        selection={selection}
        onSelectionChange={onSelectionChange}
        onConnect={() => {}}
        onReplug={() => {}}
        connectable
        viewRef={{ current: null }}
        reveal={null}
        onRevealed={() => {}}
        {...extra}
      />
    </div>
  )
  const r = render(ui(shown))
  const pane = r.container.querySelector<HTMLElement>('.react-flow__pane')!
  // 中身を替えて描き直す（graph を取り直した、など）
  const redraw = (next: typeof shown) => r.rerender(ui(next))
  return { ...r, onSelectionChange, pane, redraw }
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

// 箱を測れるようにする（describe の中で呼ぶ）。
function measurable() {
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
}

describe('Diagram：重なる線を、自動でずらす', () => {
  measurable()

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

describe('Diagram：線のハンドルで、引っ張る', () => {
  measurable()
  beforeEach(() => {
    // マウスなどがある（選んだ線の両端に、掴む所が出る）
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(any-pointer: fine)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })

  // PC（0, 0）− モニター（300, 200）の線 c9（1 度折れる。縦の線分がある）。shift は、その図の線のずれ
  const bent = (shift = 0, monitorY = 200) => {
    const c = toDiagram(graphOf({ connections: [connectionOf({ id: 9 })], diagram_items: [onDiagram(1, 0, 0), onDiagram(2, 300, monitorY)] }), 1)
    return { ...c, lines: c.lines.map((l) => ({ ...l, shift })) }
  }
  const slider = () => screen.findByRole('slider', { name: '線の位置' })
  // 図の倍率（React Flow の viewport の scale）
  const zoomOf = (container: HTMLElement) => {
    const t = container.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform
    return Number(/scale\(([0-9.]+)\)/.exec(t)?.[1] ?? '1')
  }
  // 縦の線分の x（path の L の前後で x が同じ所）
  const verticalX = (container: HTMLElement) => {
    const d = container.querySelector('.react-flow__edge-path')!.getAttribute('d') ?? ''
    const nums = [...d.matchAll(/-?[0-9.]+/g)].map((m) => Number(m[0]))
    const pts: [number, number][] = []
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]])
    return pts.find((p, i) => i > 0 && p[0] === pts[i - 1][0] && p[1] !== pts[i - 1][1])?.[0]
  }

  test('選んだ線に、ハンドル（slider「線の位置」）が出る。値はずれ、範囲は −2000〜2000、横向き。図を動かさない印', async () => {
    renderDiagram({ type: 'line', key: 'c9' }, bent(24), { onShiftLine: vi.fn() })
    const h = await slider()
    expect(h).toHaveAttribute('aria-valuenow', '24')
    expect(h).toHaveAttribute('aria-valuemin', '-2000')
    expect(h).toHaveAttribute('aria-valuemax', '2000')
    expect(h).toHaveAttribute('aria-orientation', 'horizontal')
    expect(h).toHaveClass('nodrag', 'nopan')
    expect(h).toHaveAttribute('tabindex', '0')
  })

  test('ずれの分だけ、縦の線分が動いて描かれる', async () => {
    const { container, redraw } = renderDiagram(null, bent(0), { onShiftLine: vi.fn() })
    const x0 = await vi.waitFor(() => {
      const x = verticalX(container)
      expect(x).toBeDefined()
      return x!
    })
    redraw(bent(40))
    await vi.waitFor(() => expect(verticalX(container)).toBe(x0 + 40))
  })

  test('選んでいない線、まっすぐな線（縦の線分が無い）、箱の大きさがまだ分からない線には、出さない', async () => {
    const onShiftLine = vi.fn()
    const notSelected = renderDiagram(null, bent(), { onShiftLine })
    await vi.waitFor(() => expect(notSelected.container.querySelector('.react-flow__edge-path')).not.toBeNull())
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByRole('slider')).toBeNull()
    notSelected.unmount()
    // モニターを同じ高さに置く：まっすぐな線（端子の位置は、どちらも箱の左上として測られる）
    const straight = renderDiagram({ type: 'line', key: 'c9' }, bent(0, 0), { onShiftLine })
    await vi.waitFor(() => expect(straight.container.querySelector('.react-flow__edge-path')).not.toBeNull())
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByRole('slider')).toBeNull()
    straight.unmount()
    // 箱を測れない（ResizeObserver が知らせない）：落ちず、出さない
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    renderDiagram({ type: 'line', key: 'c9' }, bent(), { onShiftLine })
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('region', { name: '結線図' })).toBeInTheDocument()
    expect(onShiftLine).not.toHaveBeenCalled()
  })

  test('→ を 2 回で 16。少し後に 1 回だけ保存する。Shift を押しながらで 1 ずつ。Home で 0', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { redraw } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    fireEvent.keyDown(h, { key: 'ArrowRight' })
    fireEvent.keyDown(h, { key: 'ArrowRight' })
    expect(h).toHaveAttribute('aria-valuenow', '16')
    expect(onShiftLine).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(onShiftLine).toHaveBeenCalledTimes(1))
    expect(onShiftLine).toHaveBeenCalledWith(expect.objectContaining({ key: 'c9' }), 16)
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(onShiftLine).toHaveBeenCalledTimes(1)
    // 保存した値が、graph に入った
    redraw(bent(16))
    expect(h).toHaveAttribute('aria-valuenow', '16')
    fireEvent.keyDown(h, { key: 'ArrowLeft', shiftKey: true })
    expect(h).toHaveAttribute('aria-valuenow', '15')
    fireEvent.keyDown(h, { key: 'Home' })
    expect(h).toHaveAttribute('aria-valuenow', '0')
    await vi.waitFor(() => expect(onShiftLine).toHaveBeenCalledTimes(2))
    expect(onShiftLine).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'c9' }), 0)
  })

  test('引っ張った量は、図の座標（画面の px を倍率で割る）。離したら保存する', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { container } = renderDiagram({ type: 'line', key: 'c9' }, bent(8), { onShiftLine })
    const h = await slider()
    const zoom = zoomOf(container)
    expect(zoom).not.toBe(1)
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 160, clientY: 130, pointerId: 1 })
    const moved = 8 + Math.round(60 / zoom)
    expect(h).toHaveAttribute('aria-valuenow', String(moved))
    expect(onShiftLine).not.toHaveBeenCalled()
    fireEvent.pointerUp(h, { clientX: 160, clientY: 130, pointerId: 1 })
    expect(onShiftLine).toHaveBeenCalledTimes(1)
    expect(onShiftLine).toHaveBeenCalledWith(expect.objectContaining({ key: 'c9' }), moved)
  })

  test('引っ張っている最中の Esc で、動かす前へ戻す（保存しない。選ぶのもやめない）', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { onSelectionChange } = renderDiagram({ type: 'line', key: 'c9' }, bent(8), { onShiftLine })
    const h = await slider()
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 300, clientY: 100, pointerId: 1 })
    expect(h).not.toHaveAttribute('aria-valuenow', '8')
    const seen = vi.fn()
    document.addEventListener('keydown', seen)
    fireEvent.keyDown(h, { key: 'Escape' })
    document.removeEventListener('keydown', seen)
    expect(seen).not.toHaveBeenCalled()
    expect(h).toHaveAttribute('aria-valuenow', '8')
    fireEvent.pointerUp(h, { clientX: 300, clientY: 100, pointerId: 1 })
    expect(onShiftLine).not.toHaveBeenCalled()
    expect(onSelectionChange).not.toHaveBeenCalled()
  })

  test('引っ張っている最中に graph が取り直されても、手の中の値は戻らない', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { container, redraw } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    const zoom = zoomOf(container)
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 140, clientY: 100, pointerId: 1 })
    const held = Math.round(40 / zoom)
    redraw(bent(0))
    expect(await slider()).toHaveAttribute('aria-valuenow', String(held))
    // 別の画面で変わった値が届いても、手の中の値のまま
    redraw(bent(-80))
    expect(await slider()).toHaveAttribute('aria-valuenow', String(held))
  })

  test.each([
    // 「線の位置を戻す」に当たる変化（0 でない値から 0 へ）
    [24, 0],
    // 別の画面などで、保存済みの値から別の値へ
    [0, -40],
  ])('キーボードで動かして保存を待つ間に、線のずれが %i から %i へ外から変わったら、待ちを捨てて、その値で描く（待っていた値を送らない）', async (before, after) => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { redraw } = renderDiagram({ type: 'line', key: 'c9' }, bent(before), { onShiftLine })
    const h = await slider()
    fireEvent.keyDown(h, { key: 'ArrowRight' })
    expect(h).toHaveAttribute('aria-valuenow', String(before + 8))
    redraw(bent(after))
    expect(await slider()).toHaveAttribute('aria-valuenow', String(after))
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(onShiftLine).not.toHaveBeenCalled()
    expect(await slider()).toHaveAttribute('aria-valuenow', String(after))
  })

  test('離した後は、保存が終わるまで、その値のまま。保存に失敗したら（控えは元のまま）、元の位置へ戻る', async () => {
    let finish: (v: unknown) => void = () => {}
    const onShiftLine = vi.fn(() => new Promise((r) => (finish = r)))
    const { container } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    const zoom = zoomOf(container)
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 140, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(h, { clientX: 140, clientY: 100, pointerId: 1 })
    expect(h).toHaveAttribute('aria-valuenow', String(Math.round(40 / zoom)))
    await act(async () => {
      finish({ ok: false, fields: {}, top: null, closed: true })
      await Promise.resolve()
    })
    expect(await slider()).toHaveAttribute('aria-valuenow', '0')
  })

  test('指だけの端末（any-pointer: fine が偽）でも、選んだ線にハンドルが出る（端を掴む印は出さない）。指で引っ張れる', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { container } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    expect(container.querySelectorAll('.line-grab, .react-flow__edgeupdater')).toHaveLength(0)
    const zoom = zoomOf(container)
    // 図の倍率を打ち消して、画面の上で 44 px の当たり
    const scale = Number(/scale\(([0-9.e-]+)\)/.exec(h.style.transform)?.[1])
    expect(scale).toBeCloseTo(1 / zoom, 5)
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 3, button: 0, pointerType: 'touch' })
    fireEvent.pointerMove(h, { clientX: 140, clientY: 100, pointerId: 3, pointerType: 'touch' })
    fireEvent.pointerUp(h, { clientX: 140, clientY: 100, pointerId: 3, pointerType: 'touch' })
    expect(onShiftLine).toHaveBeenCalledWith(expect.objectContaining({ key: 'c9' }), Math.round(40 / zoom))
  })

  test('送っている最中（connectable が偽）は、ハンドルを消さずに、動かせないだけ（aria-disabled）', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine, connectable: false })
    const h = await slider()
    expect(h).toHaveAttribute('aria-disabled', 'true')
    fireEvent.keyDown(h, { key: 'ArrowRight' })
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 160, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(h, { clientX: 160, clientY: 100, pointerId: 1 })
    expect(h).toHaveAttribute('aria-valuenow', '0')
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(onShiftLine).not.toHaveBeenCalled()
  })

  test('短い縦の線分を、端子の近くまで引っ張っても、ハンドルは外れない。離すと 1 回保存する', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { container } = renderDiagram({ type: 'line', key: 'c9' }, bent(0, 30), { onShiftLine })
    const h = await slider()
    const path = () => container.querySelector('.react-flow__edge-path')!.getAttribute('d')
    const zoom = zoomOf(container)
    // 縦の線分は 30 px（端子の位置は、どちらも箱の左上として測られる）。はじめは、両端の掴む所から離れた中ほどに置ける。
    // 縦の線分を、PC の端子（線の始まり）の 4 px 右まで引っ張ると、縦の線分の上のどこも、掴む所の当たりと重なる
    const start = Number(/^M (-?[0-9.]+)/.exec(path() ?? '')?.[1])
    const x0 = verticalX(container)!
    const dx = start + 4 - x0
    fireEvent.pointerDown(h, { clientX: 500, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 500 + dx * zoom, clientY: 100, pointerId: 1 })
    const moved = Math.round(dx)
    expect(screen.getByRole('slider', { name: '線の位置' })).toBe(h)
    expect(h).toHaveAttribute('aria-valuenow', String(moved))
    fireEvent.pointerUp(h, { clientX: 500 + dx * zoom, clientY: 100, pointerId: 1 })
    expect(onShiftLine).toHaveBeenCalledTimes(1)
    expect(onShiftLine).toHaveBeenCalledWith(expect.objectContaining({ key: 'c9' }), moved)
    // 離した後も、置ける所が無ければ、前の高さのまま出し続ける
    expect(await slider()).toBeInTheDocument()
  })

  test('引っ張っている途中で選ぶのをやめた（ハンドルが外れた）ら、取り消す：手元の値は残らず、保存もしない', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { container, rerender } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    const x0 = verticalX(container)!
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    fireEvent.pointerMove(h, { clientX: 300, clientY: 100, pointerId: 1 })
    expect(verticalX(container)).not.toBe(x0)
    // 選ぶのをやめた（ページの selection が null になった）
    rerender(
      <div style={{ width: 800, height: 600 }}>
        <Diagram
          boxes={bent(0).boxes}
          lines={bent(0).lines}
          stubs={[]}
          onMove={() => {}}
          selection={null}
          onSelectionChange={() => {}}
          onConnect={() => {}}
          onReplug={() => {}}
          connectable
          viewRef={{ current: null }}
          reveal={null}
          onRevealed={() => {}}
          onShiftLine={onShiftLine}
        />
      </div>,
    )
    await vi.waitFor(() => expect(screen.queryByRole('slider')).toBeNull())
    await vi.waitFor(() => expect(verticalX(container)).toBe(x0))
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(onShiftLine).not.toHaveBeenCalled()
  })

  test('キーボードで動かして保存を待つ間に選ぶのをやめたら、待っていた値を、すぐ保存する', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    const { rerender } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    fireEvent.keyDown(h, { key: 'ArrowRight' })
    rerender(
      <div style={{ width: 800, height: 600 }}>
        <Diagram
          boxes={bent(0).boxes}
          lines={bent(0).lines}
          stubs={[]}
          onMove={() => {}}
          selection={null}
          onSelectionChange={() => {}}
          onConnect={() => {}}
          onReplug={() => {}}
          connectable
          viewRef={{ current: null }}
          reveal={null}
          onRevealed={() => {}}
          onShiftLine={onShiftLine}
        />
      </div>,
    )
    await vi.waitFor(() => expect(screen.queryByRole('slider')).toBeNull())
    expect(onShiftLine).toHaveBeenCalledTimes(1)
    expect(onShiftLine).toHaveBeenCalledWith(expect.objectContaining({ key: 'c9' }), 8)
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(onShiftLine).toHaveBeenCalledTimes(1)
  })

  test('引っ張っている最中の ← → は、動かさず、ページへも伝えない（既定の動きを止める）', async () => {
    const onShiftLine = vi.fn(() => Promise.resolve({ ok: true }))
    renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine })
    const h = await slider()
    fireEvent.pointerDown(h, { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    const notCanceled = fireEvent.keyDown(h, { key: 'ArrowRight' })
    expect(notCanceled).toBe(false)
    expect(h).toHaveAttribute('aria-valuenow', '0')
  })

  test('ハンドルを押しても、線の選択はやめない（図の空いた所の扱いにしない）', async () => {
    const { onSelectionChange } = renderDiagram({ type: 'line', key: 'c9' }, bent(0), { onShiftLine: vi.fn() })
    const h = await slider()
    fireEvent.click(h)
    expect(onSelectionChange).not.toHaveBeenCalled()
  })
})
