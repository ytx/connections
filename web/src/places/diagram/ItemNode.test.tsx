import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { ConnectionMode, ReactFlow, type NodeChange, type NodeChangeset, type NodeProps } from '@xyflow/react'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import ItemNode, { type ItemNodeType } from './ItemNode'
import type { Box, Stub } from './model'
import { StubContext } from './stubContext'
import { ReadOnlyContext } from '../readOnly'

// React Flow の外で描けるよう、端子はにせものにし、useUpdateNodeInternals の呼び出しを数える。
// 端子を押したときの確かめ（下の describe）では、本物の React Flow の中で、本物の端子を使う
const update = vi.fn()
const fake = vi.hoisted(() => ({ on: true }))
vi.mock('@xyflow/react', async (original) => {
  const rf = await original<typeof import('@xyflow/react')>()
  return {
    ...rf,
    Handle: (props: Parameters<typeof rf.Handle>[0]) =>
      fake.on ? <span data-handle={props.id} data-position={props.position} /> : <rf.Handle {...props} />,
    useUpdateNodeInternals: () => (fake.on ? update : rf.useUpdateNodeInternals()),
  }
})

const boxOf = (over: Partial<Box> = {}): Box => ({
  itemId: 1,
  title: 'PC',
  kind: 'device',
  x: 0,
  y: 0,
  ports: [
    { portId: 11, label: 'HDMI', named: true, shape: 'hdmi', gender: 'female', direction: 'out', connectionId: null },
    { portId: 12, label: 'LAN', named: true, shape: 'rj45', gender: 'female', direction: 'none', connectionId: null },
  ],
  ...over,
})

const propsOf = (box: Box, stubs: Stub[] = []) => ({ id: 'item-1', data: { box, stubs } }) as unknown as NodeProps<ItemNodeType>

describe('ItemNode', () => {
  test('名前を作った端子には、横の形の文字を出さない（形が 2 回出るため）。利用者が名前を付けた端子には出す', () => {
    const box = boxOf({
      ports: [
        { portId: 11, label: 'HDMI 入力 1', named: false, shape: 'hdmi', gender: 'female', direction: 'in', connectionId: null },
        { portId: 12, label: '上流', named: true, shape: 'usb-a', gender: 'male', direction: 'out', connectionId: null },
      ],
    })
    const { container } = render(<ItemNode {...propsOf(box)} />)
    const items = Array.from(container.querySelectorAll('.item-node-port'))
    expect(items.map((li) => li.querySelector('.item-node-port-label')?.textContent)).toEqual(['HDMI 入力 1', '上流'])
    expect(items.map((li) => li.querySelector('.item-node-port-shape')?.textContent ?? null)).toEqual([null, 'USB-A'])
  })

  test('種類で絞っているとき：仲間の端子を持たない箱と、仲間でない端子に data-dim。絞っていなければ付けない', () => {
    const dimmed = boxOf({ dim: false, ports: boxOf().ports.map((p) => ({ ...p, dim: p.portId === 12 })) })
    const { container, rerender } = render(<ItemNode {...propsOf(dimmed)} />)
    expect(container.querySelector('.item-node')).not.toHaveAttribute('data-dim')
    expect([...container.querySelectorAll('.item-node-port')].map((li) => li.getAttribute('data-dim'))).toEqual([null, 'true'])
    rerender(<ItemNode {...propsOf(boxOf({ dim: true, ports: boxOf().ports.map((p) => ({ ...p, dim: true })) }))} />)
    expect(container.querySelector('.item-node')).toHaveAttribute('data-dim', 'true')
    // 薄くしても、題名と端子は残る（操作は減らさない）
    expect(screen.getByText('PC')).toBeInTheDocument()
    expect(container.querySelectorAll('[data-handle]')).toHaveLength(2)
    rerender(<ItemNode {...propsOf(boxOf())} />)
    expect(container.querySelectorAll('[data-dim]')).toHaveLength(0)
  })

  test('出力の端子は右、ほかは左', () => {
    const { container } = render(<ItemNode {...propsOf(boxOf())} />)
    const handles = [...container.querySelectorAll('[data-handle]')].map((h) => [h.getAttribute('data-handle'), h.getAttribute('data-position')])
    expect(handles).toEqual([
      ['port-11', 'right'],
      ['port-12', 'left'],
    ])
  })

  test('ポートの向きや並びが変わったときだけ、端子の位置を測り直させる（useUpdateNodeInternals）', () => {
    update.mockClear()
    const box = boxOf()
    const r = render(<ItemNode {...propsOf(box)} />)
    const afterMount = update.mock.calls.length
    // 題名だけ変わる → 呼ばない
    r.rerender(<ItemNode {...propsOf({ ...box, title: '新しい名前' })} />)
    expect(update.mock.calls.length).toBe(afterMount)
    // 向きが変わる（out → in）→ 呼ぶ
    const flipped = boxOf({ ports: box.ports.map((p) => (p.portId === 11 ? { ...p, direction: 'in' as const } : p)) })
    r.rerender(<ItemNode {...propsOf(flipped)} />)
    expect(update).toHaveBeenLastCalledWith('item-1')
    expect(update.mock.calls.length).toBe(afterMount + 1)
    // 並びが変わる → 呼ぶ
    r.rerender(<ItemNode {...propsOf({ ...flipped, ports: [...flipped.ports].reverse() })} />)
    expect(update.mock.calls.length).toBe(afterMount + 2)
  })

  test('線の相手がこの図に無い端子の横に、相手の印。押すと、その印を選ぶ（箱の押した知らせへは伝えない）', () => {
    const pick = vi.fn()
    const outer = vi.fn()
    const stub: Stub = { key: 's1-11', itemId: 1, portId: 11, other: { itemId: 2, title: 'モニター', diagramIds: [] }, families: ['video'] }
    const box = boxOf({ ports: boxOf().ports.map((p) => (p.portId === 11 ? { ...p, connectionId: 5 } : p)) })
    render(
      <div onClick={outer}>
        <StubContext value={{ pick, selected: 's1-11' }}>
          <ItemNode {...propsOf(box, [stub])} />
        </StubContext>
      </div>,
    )
    const marks = screen.getAllByRole('button')
    expect(marks).toHaveLength(1)
    const mark = screen.getByRole('button', { name: 'この図に無い相手: モニター' })
    // 出力の端子（右）の行に、名前つきで出る。選んでいる印は押された状態
    expect(mark.closest('li')).toHaveTextContent('HDMI')
    expect(mark).toHaveClass('item-stub-right', 'nodrag')
    expect(mark).toHaveTextContent('モニター')
    expect(mark).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(mark)
    expect(pick).toHaveBeenCalledWith('s1-11')
    expect(outer).not.toHaveBeenCalled()
  })
})

// 本物の React Flow の中の箱。箱の選択の変化（select）と、つないだ端子を記録する
describe('ItemNode：端子を押す', () => {
  beforeAll(() => {
    fake.on = false
    // jsdom には ResizeObserver が無い（React Flow が箱の大きさを測るのに使う）
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    // jsdom には elementFromPoint も無い。null を返すと、React Flow は押した端子そのものを使う
    document.elementFromPoint ??= () => null
  })
  afterAll(() => {
    fake.on = true
  })

  function renderFlow() {
    const selects: NodeChange<ItemNodeType>[] = []
    const onConnect = vi.fn()
    const nodes: ItemNodeType[] = [
      { id: 'item-1', type: 'item', position: { x: 0, y: 0 }, data: { box: boxOf(), stubs: [] } },
      { id: 'item-2', type: 'item', position: { x: 400, y: 0 }, data: { box: boxOf({ itemId: 2, title: 'モニター' }), stubs: [] } },
    ]
    render(
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow<ItemNodeType>
          nodes={nodes}
          nodeTypes={{ item: ItemNode }}
          onNodesChange={(changes: NodeChangeset<ItemNodeType>) => selects.push(...changes.getByType('select'))}
          onConnect={onConnect}
          connectionMode={ConnectionMode.Loose}
        />
      </div>,
    )
    return { selects, onConnect }
  }
  const handle = (node: string, port: number) =>
    document.querySelector<HTMLElement>(`[data-nodeid="${node}"][data-handleid="port-${port}"]`)!

  test('端子を押しても、箱は選ばれない（つないでいる途中の 2 つ目の端子でも）', () => {
    const { selects, onConnect } = renderFlow()
    fireEvent.click(handle('item-1', 11))
    fireEvent.click(handle('item-2', 12))
    // 順にタップしてつなぐ動きは、そのまま
    expect(onConnect).toHaveBeenCalledTimes(1)
    expect(selects).toEqual([])
  })

  test('箱の本体を押すと、選ばれる', () => {
    const { selects } = renderFlow()
    fireEvent.click(screen.getByText('モニター'))
    expect(selects).toEqual([expect.objectContaining({ id: 'item-2', selected: true })])
  })

  test('読み取り専用では、つながっている端子を押しても、箱が選ばれる（禁止の形にしない印 port-readonly）', () => {
    const selects: NodeChange<ItemNodeType>[] = []
    const taken = boxOf({ ports: boxOf().ports.map((p) => (p.portId === 11 ? { ...p, connectionId: 5 } : p)) })
    render(
      <ReadOnlyContext value={true}>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow<ItemNodeType>
            nodes={[{ id: 'item-1', type: 'item', position: { x: 0, y: 0 }, data: { box: taken, stubs: [] } }]}
            nodeTypes={{ item: ItemNode }}
            onNodesChange={(changes: NodeChangeset<ItemNodeType>) => selects.push(...changes.getByType('select'))}
            connectionMode={ConnectionMode.Loose}
          />
        </div>
      </ReadOnlyContext>,
    )
    const h = handle('item-1', 11)
    expect(h).toHaveClass('port-taken', 'port-readonly')
    expect(handle('item-1', 12)).not.toHaveClass('port-readonly')
    fireEvent.click(h)
    expect(selects).toEqual([expect.objectContaining({ id: 'item-1', selected: true })])
  })
})

// 読み取り専用で、つながっている端子を「禁止」の形にしない CSS（ライブラリの pointer-events を戻し、下の箱へ通す）
describe('index.css：読み取り専用の端子', () => {
  test('port-readonly は、押した知らせを受けない（箱へ通す）', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../../index.css'), 'utf8')
    const rule = /\.diagram \.react-flow__handle\.port-taken\.port-readonly\s*\{([^}]*)\}/.exec(css)
    expect(rule?.[1]).toMatch(/pointer-events:\s*none/)
  })
})
