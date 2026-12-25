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
  describe('家具を回す（rotate）', () => {
    test('机と、上の PC を、1 回の PUT で送る（大きさと向きつき）。床のモニターは送らない。図は、送った値のまま', async () => {
      const calls = stubApi({ 'PUT /api/rooms/1/layout': () => json({ ok: true }) })
      const { hook, cached } = setup()
      let result: string | undefined
      await act(async () => {
        result = await hook.result.current.rotate(1)
      })
      expect(result).toBe('sent')
      // 机 (50, 50) 120 × 60 → (80, 20) 60 × 120。PC (80, 70)：u = 30、v = 20 → (80 + 60 − 20, 20 + 30)
      expect(puts(calls).map((c) => c.body)).toEqual([
        { furniture: [{ id: 1, x_cm: 80, y_cm: 20, width_cm: 60, depth_cm: 120 }], items: [{ id: 1, x_cm: 120, y_cm: 50, rotation: 90 }] },
      ])
      expect(cached().furniture[0]).toMatchObject({ x_cm: 80, y_cm: 20, width_cm: 60, depth_cm: 120 })
      expect(cached().items.map((i) => [i.plan_x_cm, i.plan_y_cm, i.rotation])).toEqual([
        [120, 50, 90],
        [350, 250, 0],
      ])
      expect(hook.result.current.failed).toBe(false)
      expect(calls.filter((c) => c.key.startsWith('GET'))).toHaveLength(0)
    })

    test('続けて 2 回回す → 2 回目は、1 回目の後の位置から計算する（1 回目の応答を待つ間でも）', async () => {
      let release: (r: Response) => void = () => {}
      const calls = stubApi({
        'PUT /api/rooms/1/layout': () => (puts(calls).length === 1 ? new Promise<Response>((resolve) => (release = resolve)) : json({ ok: true })),
      })
      const { hook, cached } = setup()
      let first: Promise<string> = Promise.resolve('')
      act(() => {
        first = hook.result.current.rotate(1)
      })
      await waitFor(() => expect(puts(calls)).toHaveLength(1))
      let second: Promise<string> = Promise.resolve('')
      act(() => {
        second = hook.result.current.rotate(1)
      })
      // 2 回目は、1 回目が終わるまで送らない（順に送る）
      await new Promise((r) => setTimeout(r, 20))
      expect(puts(calls)).toHaveLength(1)
      release(json({ ok: true }))
      await act(async () => {
        await Promise.all([first, second])
      })
      // 2 回で、机は元の位置と大きさ。PC は机の中心のまわりに 180 度：(80, 70) → (140, 90)、向き 180
      expect(puts(calls)[1].body).toEqual({ furniture: [{ id: 1, x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 }], items: [{ id: 1, x_cm: 140, y_cm: 90, rotation: 180 }] })
      expect(cached().furniture[0]).toMatchObject({ x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })
      expect(cached().items[0]).toMatchObject({ plan_x_cm: 140, plan_y_cm: 90, rotation: 180 })
    })

    test('動かした直後（その保存の途中）に回す → 動かした後の位置から計算し、動かした保存を送り切ってから送る', async () => {
      let release: (r: Response) => void = () => {}
      const calls = stubApi({
        'PUT /api/rooms/1/layout': () => (puts(calls).length === 1 ? new Promise<Response>((resolve) => (release = resolve)) : json({ ok: true })),
      })
      const { hook, cached } = setup()
      let rotated: Promise<string> = Promise.resolve('')
      act(() => {
        // 机を (60, 40) へ（PC も (90, 60) へ）動かし、すぐに回す
        hook.result.current.onMove([{ type: 'furniture', id: 1, x_cm: 60, y_cm: 40 }])
        rotated = hook.result.current.rotate(1)
      })
      await waitFor(() => expect(puts(calls)).toHaveLength(1))
      expect(puts(calls)[0].body).toEqual({ furniture: [{ id: 1, x_cm: 60, y_cm: 40 }], items: [{ id: 1, x_cm: 90, y_cm: 60 }] })
      await new Promise((r) => setTimeout(r, 20))
      expect(puts(calls)).toHaveLength(1)
      release(json({ ok: true }))
      await act(async () => {
        await rotated
      })
      // 机 (60, 40) → (90, 10) 60 × 120。PC (90, 60)：u = 30、v = 20 → (90 + 60 − 20, 10 + 30)
      expect(puts(calls)[1].body).toEqual({ furniture: [{ id: 1, x_cm: 90, y_cm: 10, width_cm: 60, depth_cm: 120 }], items: [{ id: 1, x_cm: 130, y_cm: 40, rotation: 90 }] })
      expect(cached().furniture[0]).toMatchObject({ x_cm: 90, y_cm: 10, width_cm: 60, depth_cm: 120 })
    })

    test('回した直後に引く → 引いた位置は、回した後の位置から決まり、回した保存の後に送る', async () => {
      let release: (r: Response) => void = () => {}
      const calls = stubApi({
        'PUT /api/rooms/1/layout': () => (puts(calls).length === 1 ? new Promise<Response>((resolve) => (release = resolve)) : json({ ok: true })),
      })
      const { hook, cached } = setup()
      let rotated: Promise<string> = Promise.resolve('')
      act(() => {
        rotated = hook.result.current.rotate(1)
      })
      await waitFor(() => expect(puts(calls)).toHaveLength(1))
      // 回した机 (80, 20) を (100, 30) へ引く。上の PC (120, 50) も同じだけ動く
      act(() => void hook.result.current.onMove([{ type: 'furniture', id: 1, x_cm: 100, y_cm: 30 }]))
      await new Promise((r) => setTimeout(r, 20))
      expect(puts(calls)).toHaveLength(1)
      release(json({ ok: true }))
      await act(async () => {
        await rotated
      })
      await waitFor(() => expect(puts(calls)).toHaveLength(2))
      expect(puts(calls)[1].body).toEqual({ furniture: [{ id: 1, x_cm: 100, y_cm: 30 }], items: [{ id: 1, x_cm: 140, y_cm: 60 }] })
      expect(cached().furniture[0]).toMatchObject({ x_cm: 100, y_cm: 30, width_cm: 60, depth_cm: 120 })
      expect(cached().items[0]).toMatchObject({ plan_x_cm: 140, plan_y_cm: 60, rotation: 90 })
    })

    test('回すと部屋からはみ出す → 送らず、outside。図は、そのまま', async () => {
      const calls = stubApi({})
      // 部屋の奥行き 100 に、机 (0, 20) 120 × 60。回すと 60 × 120 で、上が −10
      const { hook, cached } = setup(graphOf({ rooms: [roomOf({ id: 1, depth_cm: 100 })], furniture: [furnitureOf({ id: 1, x_cm: 0, y_cm: 20 })], items: [] }))
      let result: string | undefined
      await act(async () => {
        result = await hook.result.current.rotate(1)
      })
      expect(result).toBe('outside')
      expect(calls).toHaveLength(0)
      expect(cached().furniture[0]).toMatchObject({ x_cm: 0, y_cm: 20, width_cm: 120, depth_cm: 60 })
    })

    test('失敗（422）→ 大きさ・位置・向きを元に戻し、取り直す。投げる。位置の保存の失敗の印は出さない。送り直さない', async () => {
      let release: (r: Response) => void = () => {}
      const calls = stubApi({
        'PUT /api/rooms/1/layout': () => new Promise<Response>((resolve) => (release = resolve)),
        'GET /api/places/1/graph': () => json(start()),
      })
      const { hook, cached } = setup()
      let rotated: Promise<string> = Promise.resolve('')
      act(() => {
        rotated = hook.result.current.rotate(1)
      })
      await waitFor(() => expect(cached().furniture[0].width_cm).toBe(60))
      release(failure(422, 'VALIDATION', { furniture: '部屋の外に出ます' }))
      let error: unknown
      await act(async () => {
        await rotated.catch((e: unknown) => (error = e))
      })
      expect(error).toBeDefined()
      expect(cached().furniture[0]).toMatchObject({ x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })
      expect(cached().items[0]).toMatchObject({ plan_x_cm: 80, plan_y_cm: 70, rotation: 0 })
      expect(hook.result.current.failed).toBe(false)
      await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph')).toHaveLength(1))
      expect(puts(calls)).toHaveLength(1)
    })

    test('回すのを送っている間に引いた位置の保存が、回すのの失敗の後に失敗する → 位置の保存の失敗の印が出る', async () => {
      const releases: ((r: Response) => void)[] = []
      const calls = stubApi({
        'PUT /api/rooms/1/layout': () => new Promise<Response>((resolve) => releases.push(resolve)),
        'GET /api/places/1/graph': () => json(start()),
      })
      const { hook } = setup()
      let rotated: Promise<string> = Promise.resolve('')
      act(() => {
        rotated = hook.result.current.rotate(1)
      })
      await waitFor(() => expect(puts(calls)).toHaveLength(1))
      // 回すのの応答を待つ間に、床のモニターを引く（順に送るので、後ろに並ぶ）
      act(() => void hook.result.current.onMove([{ type: 'item', id: 2, x_cm: 300, y_cm: 250 }]))
      // 回すのが失敗する（投げる。回すのの失敗では、位置の保存の失敗の印は出さない）
      act(() => releases[0](failure(422, 'VALIDATION', { furniture: '部屋の外に出ます' })))
      await act(async () => {
        await rotated.catch(() => {})
      })
      expect(hook.result.current.failed).toBe(false)
      // 後ろに並んだ位置の保存が送られ、失敗する → 印が出る
      await waitFor(() => expect(puts(calls)).toHaveLength(2))
      act(() => releases[1](failure(500, 'INTERNAL', {})))
      await waitFor(() => expect(hook.result.current.failed).toBe(true))
    })
  })
})
