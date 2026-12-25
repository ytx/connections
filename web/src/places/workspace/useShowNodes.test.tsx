import type { ReactFlowInstance } from '@xyflow/react'
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { useShowNodes, type ShowRequest } from './useShowNodes'

// 図の枠の大きさを、テストの中で変えられる div（clientWidth、clientHeight）
function frameOf(width: number, height: number) {
  const div = document.createElement('div')
  const size = { width, height }
  Object.defineProperty(div, 'clientWidth', { get: () => size.width })
  Object.defineProperty(div, 'clientHeight', { get: () => size.height })
  return { div, size }
}

// ResizeObserver の代わり。notify() で、ブラウザが大きさの変化を知らせたのと同じことをする
let observers: (() => void)[] = []
function stubResizeObserver() {
  observers = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private callback: () => void
      constructor(callback: () => void) {
        this.callback = callback
      }
      observe() {
        observers.push(this.callback)
      }
      unobserve() {}
      disconnect() {
        observers = observers.filter((c) => c !== this.callback)
      }
    },
  )
}
const notify = () => observers.forEach((c) => c())
const nextFrame = () => new Promise((res) => requestAnimationFrame(res))

afterEach(() => {
  vi.unstubAllGlobals()
})

// 枠 400 × 300（画面の px）、見え方は原点 (0, 0)、倍率 1。箱は 100 × 50
function setup(nodes: Record<string, { x: number; y: number }>, size = { width: 400, height: 300 }) {
  const setCenter = vi.fn(async () => true)
  const instance = {
    current: {
      getNode: (id: string) => (nodes[id] ? { id, position: nodes[id], width: 100, height: 50 } : undefined),
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      setCenter,
    } as unknown as ReactFlowInstance,
  }
  const frame = frameOf(size.width, size.height)
  const wrapper = { current: frame.div }
  const hook = renderHook(({ req }) => useShowNodes(wrapper, instance, req), {
    initialProps: { req: null as ShowRequest | null },
  })
  return { ...hook, setCenter, frame }
}

describe('useShowNodes', () => {
  test('箱の大きさは、測った値が無ければ、node の width と height（配置図の箱）を使う', async () => {
    const h = setup({ 'item-1': { x: 10, y: 500 } })
    h.rerender({ req: { ids: ['item-1'], seq: 1 } })
    await nextFrame()
    expect(h.setCenter).toHaveBeenCalledWith(60, 525, { zoom: 1 })
  })

  test('枠の大きさが変わらないまま見せたら、頼みは消える（後で枠の大きさが変わっても、もう動かさない）', async () => {
    stubResizeObserver()
    const h = setup({ 'item-1': { x: 10, y: 500 } })
    h.rerender({ req: { ids: ['item-1'], seq: 1 } })
    await nextFrame()
    expect(h.setCenter).toHaveBeenCalledTimes(1)
    // 利用者が図や箱を動かした後に、枠の大きさが変わる（パネルを開いた、など）
    h.frame.size.height = 150
    notify()
    await nextFrame()
    await nextFrame()
    expect(h.setCenter).toHaveBeenCalledTimes(1)
  })

  test('頼んだときに枠の大きさが変わっていたら（パネルが開いて枠が縮んだ）、変化が知らされてから 1 回だけ見せる', async () => {
    stubResizeObserver()
    const h = setup({ 'item-1': { x: 10, y: 500 } })
    // 選ぶと同時にパネルが開き、枠が縮む（図のライブラリは、まだ古い大きさを持っている）
    h.frame.size.height = 150
    h.rerender({ req: { ids: ['item-1'], seq: 1 } })
    await nextFrame()
    expect(h.setCenter).not.toHaveBeenCalled()
    notify()
    await nextFrame()
    expect(h.setCenter).toHaveBeenCalledTimes(1)
    // その後の変化では、動かさない
    h.frame.size.height = 300
    notify()
    await nextFrame()
    expect(h.setCenter).toHaveBeenCalledTimes(1)
  })

  test('利用者が図を動かし始めたら、待っている頼みを取りやめる', async () => {
    stubResizeObserver()
    const h = setup({ 'item-1': { x: 10, y: 500 } })
    h.frame.size.height = 150
    h.rerender({ req: { ids: ['item-1'], seq: 1 } })
    await nextFrame()
    h.result.current.onMoveStart(new MouseEvent('mousedown'))
    notify()
    await nextFrame()
    expect(h.setCenter).not.toHaveBeenCalled()
  })
})
