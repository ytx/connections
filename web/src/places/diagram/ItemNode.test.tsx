import { render } from '@testing-library/react'
import type { NodeProps } from '@xyflow/react'
import { describe, expect, test, vi } from 'vitest'
import ItemNode, { type ItemNodeType } from './ItemNode'
import type { Box } from './model'

// React Flow の外で描けるよう、端子はにせものにし、useUpdateNodeInternals の呼び出しを数える
const update = vi.fn()
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  Handle: ({ id, position }: { id: string; position: string }) => <span data-handle={id} data-position={position} />,
  useUpdateNodeInternals: () => update,
}))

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
