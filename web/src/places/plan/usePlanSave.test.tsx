import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, test } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import { failure, json, stubApi } from '../../test/definitions'
import { furnitureOf, graphOf, itemOf, roomOf } from '../../test/places'
import { getGraph, placeKeys } from '../api'
import type { Graph } from '../types'
import { usePlanSave } from './usePlanSave'

// 書斎（400 × 300）に、机 (50, 50) 120 × 60。PC は机の上 (80, 70)、モニターは床 (350, 250)
const start = (): Graph =>
  graphOf({
    rooms: [roomOf({ id: 1 })],
    furniture: [furnitureOf({ id: 1 })],
    items: [
      itemOf({ id: 1, room_id: 1, plan_x_cm: 80, plan_y_cm: 70 }),
      itemOf({ id: 2, definition_id: 2, room_id: 1, plan_x_cm: 350, plan_y_cm: 250 }),
    ],
  })

function setup(graph: Graph = start()) {
  const client = createQueryClient()
  const defaults = client.getDefaultOptions()
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retryDelay: 0 } })
  client.setQueryData(placeKeys.graph(1), graph)
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  // ページと同じく、graph を見ている問い合わせを置く（取り直しは、見られている問い合わせだけに走る）
  const hook = renderHook(
    () => {
      useQuery({ queryKey: placeKeys.graph(1), queryFn: () => getGraph(1), staleTime: Infinity })
      return usePlanSave(1, 1)
    },
    { wrapper },
  )
  const cached = () => client.getQueryData<Graph>(placeKeys.graph(1))!
  return { client, hook, cached }
}

const puts = (calls: { key: string; body: unknown }[]) => calls.filter((c) => c.key === 'PUT /api/rooms/1/layout')

describe('usePlanSave', () => {
  test('家具を動かす → 家具と、乗っている実物の新しい位置を、1 回の PUT で送る。床の実物は入らない', async () => {
    const calls = stubApi({ 'PUT /api/rooms/1/layout': () => json({ ok: true }) })
    const { hook, cached } = setup()
    act(() => hook.result.current.onMove([{ type: 'furniture', id: 1, x_cm: 60, y_cm: 40 }]))
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0].body).toEqual({ furniture: [{ id: 1, x_cm: 60, y_cm: 40 }], items: [{ id: 1, x_cm: 90, y_cm: 60 }] })
    // 図は、送った位置のまま（取り直さない）
    expect(cached().furniture[0]).toMatchObject({ x_cm: 60, y_cm: 40 })
    expect(cached().items.map((i) => [i.plan_x_cm, i.plan_y_cm])).toEqual([
      [90, 60],
      [350, 250],
    ])
    expect(hook.result.current.failed).toBe(false)
    expect(calls.filter((c) => c.key.startsWith('GET'))).toHaveLength(0)
  })

  test('実物を動かす → その実物だけ（家具の上から床へ、もただの位置の変更）', async () => {
    const calls = stubApi({ 'PUT /api/rooms/1/layout': () => json({ ok: true }) })
    const { hook } = setup()
    let sent: boolean | undefined
    act(() => {
      sent = hook.result.current.onMove([{ type: 'item', id: 1, x_cm: 300, y_cm: 20 }])
    })
    expect(sent).toBe(true)
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0].body).toEqual({ furniture: [], items: [{ id: 1, x_cm: 300, y_cm: 20 }] })
  })

  test('動かしていなければ（同じ位置）、送らない', async () => {
    const calls = stubApi({})
    const { hook } = setup()
    let sent: boolean | undefined
    act(() => {
      sent = hook.result.current.onMove([
        { type: 'furniture', id: 1, x_cm: 50, y_cm: 50 },
        { type: 'item', id: 2, x_cm: 350, y_cm: 250 },
      ])
    })
    // 送らなかったことを返す（図は、箱を graph の位置に戻す）
    expect(sent).toBe(false)
    act(() => {
      sent = hook.result.current.onMove([])
    })
    expect(sent).toBe(false)
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toHaveLength(0)
  })

  test('部屋の外の位置は、部屋の中に収めてから送る', async () => {
    const calls = stubApi({ 'PUT /api/rooms/1/layout': () => json({ ok: true }) })
    const { hook } = setup()
    act(() =>
      hook.result.current.onMove([
        { type: 'item', id: 2, x_cm: 401, y_cm: -1 },
        { type: 'furniture', id: 1, x_cm: 290, y_cm: 250 },
      ]),
    )
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    // 机は 120 × 60 なので、左上は (280, 240) まで。乗っている PC も同じだけ動く
    expect(puts(calls)[0].body).toEqual({
      furniture: [{ id: 1, x_cm: 280, y_cm: 240 }],
      items: [
        { id: 2, x_cm: 400, y_cm: 0 },
        { id: 1, x_cm: 310, y_cm: 260 },
      ],
    })
  })

  test('失敗 → 位置を元に戻し、graph を取り直し、誤りの印。送り直さない', async () => {
    let resolvePut: (r: Response) => void = () => {}
    const fresh = start()
    const calls = stubApi({
      'PUT /api/rooms/1/layout': () => new Promise<Response>((res) => (resolvePut = res)),
      'GET /api/places/1/graph': () => json(fresh),
    })
    const { hook, cached } = setup()
    act(() => hook.result.current.onMove([{ type: 'furniture', id: 1, x_cm: 60, y_cm: 40 }]))
    await waitFor(() => expect(cached().furniture[0].x_cm).toBe(60))
    resolvePut(failure(422, 'VALIDATION', { 'furniture.0.x_cm': 'x' }))
    await waitFor(() => expect(hook.result.current.failed).toBe(true))
    expect(cached().furniture[0]).toMatchObject({ x_cm: 50, y_cm: 50 })
    expect(cached().items[0]).toMatchObject({ plan_x_cm: 80, plan_y_cm: 70 })
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(1))
    expect(puts(calls)).toHaveLength(1)
  })

  test('refresh：位置の保存の途中なら、保存が終わってから取り直す。返す Promise は、その取り直しの後に解決する', async () => {
    let release: (r: Response) => void = () => {}
    const calls = stubApi({
      'PUT /api/rooms/1/layout': () => new Promise<Response>((resolve) => (release = resolve)),
      'GET /api/places/1/graph': () => json(start()),
    })
    const { hook } = setup()
    act(() => void hook.result.current.onMove([{ type: 'item', id: 2, x_cm: 300, y_cm: 250 }]))
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    let done = false
    act(() => void hook.result.current.refresh().then(() => (done = true)))
    await new Promise((r) => setTimeout(r, 20))
    expect(calls.filter((c) => c.key.startsWith('GET'))).toHaveLength(0)
    expect(done).toBe(false)
    release(json({ ok: true }))
    await waitFor(() => expect(done).toBe(true))
    expect(calls.filter((c) => c.key.startsWith('GET'))).toHaveLength(1)
  })

  test('refresh：保存の途中でなければ、すぐ取り直す', async () => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => json(start()) })
    const { hook } = setup()
    await act(() => hook.result.current.refresh())
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
  })
})
