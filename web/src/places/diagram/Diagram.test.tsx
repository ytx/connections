import { fireEvent, render } from '@testing-library/react'
import type { SetStateAction } from 'react'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { connectionOf, graphOf } from '../../test/places'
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

function renderDiagram(selection: Selection | null) {
  const onSelectionChange = vi.fn()
  const r = render(
    <div style={{ width: 800, height: 600 }}>
      <Diagram
        boxes={content.boxes}
        lines={content.lines}
        stubs={content.stubs}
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
