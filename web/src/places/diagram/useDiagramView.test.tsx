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
