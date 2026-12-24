import { fireEvent, render, screen } from '@testing-library/react'
import { ConnectionMode, ReactFlow, type NodeChange, type NodeChangeset, type NodeProps } from '@xyflow/react'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import ItemNode, { type ItemNodeType } from './ItemNode'
import type { Box } from './model'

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
    { portId: 11, label: 'HDMI', shape: 'hdmi', gender: 'female', direction: 'out', connectionId: null },
    { portId: 12, label: 'LAN', shape: 'rj45', gender: 'female', direction: 'none', connectionId: null },
  ],
  ...over,
})

const propsOf = (box: Box) => ({ id: 'item-1', data: { box } }) as unknown as NodeProps<ItemNodeType>

describe('ItemNode', () => {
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
      { id: 'item-1', type: 'item', position: { x: 0, y: 0 }, data: { box: boxOf() } },
      { id: 'item-2', type: 'item', position: { x: 400, y: 0 }, data: { box: boxOf({ itemId: 2, title: 'モニター' }) } },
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
})
