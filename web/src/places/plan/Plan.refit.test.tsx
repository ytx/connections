import { render } from '@testing-library/react'
import { useEffect } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { graphOf, itemOf, roomOf } from '../../test/places'
import type { Graph } from '../types'
import Plan from './Plan'
import { toPlan } from './planModel'

// 図のライブラリの代わり。最初に 1 回だけ onInit で、にせものの instance を渡す（fitView を数える）
const fitView = vi.fn(async () => true)
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  function ReactFlow({ onInit }: { onInit?: (i: unknown) => void }) {
    useEffect(() => {
      onInit?.({ fitView, getViewport: () => ({ x: 0, y: 0, zoom: 1 }), getNode: () => undefined })
    }, [onInit])
    return null
  }
  return { ...actual, ReactFlow, Background: () => null, Controls: () => null }
})

const graph = (room = roomOf({ id: 1 }), x = 100): Graph =>
  graphOf({ rooms: [room], items: [itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: x, plan_y_cm: 80 })] })

const nextFrame = () => new Promise((res) => requestAnimationFrame(res))

describe('Plan の収め直し', () => {
  test('部屋の大きさが変わると、全体を収め直す。位置だけが変わったときは、収め直さない', async () => {
    const ui = (g: Graph) => <Plan plan={toPlan(g, 1)} onMove={() => true} />
    const { rerender } = render(ui(graph()))
    await nextFrame()
    expect(fitView).toHaveBeenCalledTimes(1)
    rerender(ui(graph(roomOf({ id: 1 }), 200)))
    await nextFrame()
    await nextFrame()
    expect(fitView).toHaveBeenCalledTimes(1)
    rerender(ui(graph(roomOf({ id: 1, width_cm: 1200 }), 200)))
    await nextFrame()
    await nextFrame()
    expect(fitView).toHaveBeenCalledTimes(2)
  })
})
