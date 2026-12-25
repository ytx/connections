import type { ReactFlowInstance } from '@xyflow/react'
import { renderHook, waitFor } from '@testing-library/react'
import { StrictMode, createRef } from 'react'
import { describe, expect, test, vi } from 'vitest'
import type { DiagramView } from './Diagram'
import { useDiagramView } from './useDiagramView'

describe('useDiagramView', () => {
  test('StrictMode の下で、描いた時点で測り終えていても（効果が 2 回走る）、最初の収めが行われ、fitted になる', async () => {
    const viewRef = createRef<DiagramView>()
    const { result } = renderHook(() => useDiagramView(viewRef, true), { wrapper: StrictMode })
    await waitFor(() => expect(result.current.fitted).toBe(true))
  })

  test('StrictMode の下で、後から測り終えたときも、最初の収めは 1 回だけ', async () => {
    const setViewport = vi.fn(async () => true)
    const instance = { getNodes: () => [{ id: 'i1', position: { x: 0, y: 0 }, measured: { width: 100, height: 50 } }], setViewport }
    const viewRef = createRef<DiagramView>()
    const { result, rerender } = renderHook(({ measured }) => useDiagramView(viewRef, measured), {
      initialProps: { measured: false },
      wrapper: StrictMode,
    })
    result.current.wrapper.current = document.createElement('div')
    result.current.onInit(instance as unknown as ReactFlowInstance)
    expect(result.current.fitted).toBe(false)
    rerender({ measured: true })
    await waitFor(() => expect(result.current.fitted).toBe(true))
    expect(setViewport).toHaveBeenCalledTimes(1)
    // 測り直しても（箱が増えた、など）、収め直さない
    rerender({ measured: false })
    rerender({ measured: true })
    await new Promise((res) => requestAnimationFrame(res))
    expect(setViewport).toHaveBeenCalledTimes(1)
  })
})

// 見せる：枠 400 × 300（画面の px）、いまの見え方は原点 (0, 0)、倍率 1（図の座標 0〜400 × 0〜300 が見えている）
function setupShow(nodes: Record<string, { x: number; y: number }>) {
  const setCenter = vi.fn(async () => true)
  const instance = {
    getNodes: () => [],
    getNode: (id: string) => (nodes[id] ? { id, position: nodes[id], measured: { width: 100, height: 50 } } : undefined),
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setCenter,
    setViewport: vi.fn(async () => true),
  }
  const div = document.createElement('div')
  Object.defineProperty(div, 'clientWidth', { value: 400 })
  Object.defineProperty(div, 'clientHeight', { value: 300 })
  const viewRef = createRef<DiagramView>()
  const hook = renderHook(({ req }) => useDiagramView(viewRef, false, req), {
    initialProps: { req: null as { ids: number[]; seq: number } | null },
  })
  hook.result.current.wrapper.current = div
  hook.result.current.onInit(instance as unknown as ReactFlowInstance)
  return { ...hook, setCenter }
}
const nextFrame = () => new Promise((res) => requestAnimationFrame(res))

describe('useDiagramView の「見せる」', () => {
  test('見えていれば、動かさない', async () => {
    const h = setupShow({ 'item-1': { x: 10, y: 10 } })
    h.rerender({ req: { ids: [1], seq: 1 } })
    await nextFrame()
    expect(h.setCenter).not.toHaveBeenCalled()
  })

  test('見えていなければ、倍率を変えずに、箱の中央を枠の中央へ', async () => {
    const h = setupShow({ 'item-1': { x: 10, y: 500 } })
    h.rerender({ req: { ids: [1], seq: 1 } })
    await nextFrame()
    expect(h.setCenter).toHaveBeenCalledWith(60, 525, { zoom: 1 })
  })

  test('2 つの箱が、いまの倍率で入りきらなければ、先頭の箱を見せる。入りきるなら、2 つの中央', async () => {
    const far = setupShow({ 'item-1': { x: 0, y: 600 }, 'item-2': { x: 900, y: 600 } })
    far.rerender({ req: { ids: [1, 2], seq: 1 } })
    await nextFrame()
    expect(far.setCenter).toHaveBeenCalledWith(50, 625, { zoom: 1 })
    far.unmount()
    const near = setupShow({ 'item-1': { x: 0, y: 600 }, 'item-2': { x: 200, y: 600 } })
    near.rerender({ req: { ids: [1, 2], seq: 1 } })
    await nextFrame()
    expect(near.setCenter).toHaveBeenCalledWith(150, 625, { zoom: 1 })
  })
})
