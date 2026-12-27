import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { ApiFailure } from '../api/client'
import type { AskResult } from './api'
import { useAskAll } from './useAskAll'

// 答えを、テストが決めた時に返す ask のにせもの。呼ばれた id を順に記録する
function controlledAsk() {
  const asked: number[] = []
  const waiting: { resolve: (r: AskResult) => void; reject: (e: unknown) => void }[] = []
  const ask = vi.fn(
    (id: number) =>
      new Promise<AskResult>((resolve, reject) => {
        asked.push(id)
        waiting.push({ resolve, reject })
      }),
  )
  // いま待っている 1 件に答える
  const answer = async (r: AskResult | ApiFailure) => {
    const w = waiting.shift()
    if (!w) throw new Error('待っている要求がありません')
    await act(async () => {
      if (r instanceof ApiFailure) w.reject(r)
      else w.resolve(r)
    })
  }
  return { ask, asked, answer, pendingCount: () => waiting.length }
}

// 始める（start の約束は、全部が終わるまで解けないので、待たない。一覧の読みと最初の送信までを進める）
async function begin(start: () => Promise<void>) {
  await act(async () => {
    void start()
  })
}

const ok = (result: AskResult['result'] = 'published'): AskResult => ({ result, reason: null })
const apiError = (status: number, code: string) => new ApiFailure({ status, code, message: '', fields: {} })

function setup(ids: number[]) {
  const c = controlledAsk()
  const load = vi.fn(() => Promise.resolve(ids))
  const onFinish = vi.fn()
  const hook = renderHook(() => useAskAll({ ask: c.ask, load, onFinish }))
  return { ...c, load, onFinish, hook, state: () => hook.result.current }
}

describe('useAskAll（まとめて確認する）', () => {
  test('確認待ちを、古い順に、1 件ずつ送る（前の答えを待ってから次）。進みを数え、終わったら知らせる', async () => {
    const s = setup([5, 3, 8])
    expect(s.state()).toMatchObject({ running: false, done: 0, total: 0, lastError: null })
    await begin(s.state().start)
    expect(s.state()).toMatchObject({ running: true, done: 0, total: 3 })
    expect(s.asked).toEqual([5])
    expect(s.pendingCount()).toBe(1)
    await s.answer(ok())
    expect(s.state().done).toBe(1)
    expect(s.asked).toEqual([5, 3])
    expect(s.pendingCount()).toBe(1)
    await s.answer(ok('held'))
    await s.answer(ok('rejected'))
    expect(s.asked).toEqual([5, 3, 8])
    await waitFor(() => expect(s.state()).toMatchObject({ running: false, done: 3, total: 3, lastError: null }))
    expect(s.onFinish).toHaveBeenCalledTimes(1)
  })

  test('同じ回の中で、同じ定義を 2 度送らない（失敗して確認待ちに残っても）', async () => {
    const s = setup([5, 5, 3])
    await begin(s.state().start)
    await s.answer(ok('failed'))
    await s.answer(ok())
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([5, 3])
    expect(s.state().total).toBe(2)
  })

  test('「止める」は、いま送っている 1 件の答えを待ってから止まる（途中で捨てない）', async () => {
    const s = setup([1, 2, 3])
    await begin(s.state().start)
    act(() => s.state().stop())
    // まだ答えを待っている間は、動いている（止めている途中）
    expect(s.state()).toMatchObject({ running: true, stopping: true })
    await s.answer(ok())
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([1])
    expect(s.state()).toMatchObject({ done: 1, total: 3, stopping: false, lastError: null })
    expect(s.onFinish).toHaveBeenCalledTimes(1)
  })

  test('失敗（failed）が 3 回続いたら、止めて知らせる。間に成功があれば、数え直す', async () => {
    const s = setup([1, 2, 3, 4, 5, 6, 7])
    await begin(s.state().start)
    await s.answer(ok('failed'))
    await s.answer(ok('failed'))
    await s.answer(ok('held'))
    await s.answer(ok('failed'))
    await s.answer(ok('failed'))
    expect(s.state().running).toBe(true)
    await s.answer(ok('failed'))
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([1, 2, 3, 4, 5, 6])
    expect(s.state()).toMatchObject({ done: 6, lastError: 'FAILED_IN_A_ROW' })
    expect(s.onFinish).toHaveBeenCalledTimes(1)
  })

  test('回数の上限（429 REVIEW_AI_LIMIT）なら、止めて知らせる', async () => {
    const s = setup([1, 2, 3])
    await begin(s.state().start)
    await s.answer(ok())
    await s.answer(apiError(429, 'REVIEW_AI_LIMIT'))
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([1, 2])
    expect(s.state()).toMatchObject({ done: 1, lastError: 'REVIEW_AI_LIMIT' })
  })

  test('確認待ちでなくなった（409 NOT_PENDING）・消えた（404）定義は、飛ばして次へ', async () => {
    const s = setup([1, 2, 3])
    await begin(s.state().start)
    await s.answer(apiError(409, 'NOT_PENDING'))
    await s.answer(apiError(404, 'NOT_FOUND'))
    await s.answer(ok())
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([1, 2, 3])
    expect(s.state()).toMatchObject({ done: 3, lastError: null })
  })

  test('ほかの誤り（つながらない、キーが無い）は、止めて、そのコードを知らせる', async () => {
    const s = setup([1, 2])
    await begin(s.state().start)
    await s.answer(apiError(0, 'NETWORK'))
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([1])
    expect(s.state().lastError).toBe('NETWORK')
  })

  test('一覧を読めなければ、送らずに、そのコードを知らせる', async () => {
    const c = controlledAsk()
    const load = vi.fn(() => Promise.reject(apiError(0, 'NETWORK')))
    const hook = renderHook(() => useAskAll({ ask: c.ask, load }))
    await begin(hook.result.current.start)
    await waitFor(() => expect(hook.result.current.running).toBe(false))
    expect(c.asked).toEqual([])
    expect(hook.result.current.lastError).toBe('NETWORK')
  })

  test('確認待ちが 0 件なら、送らずに終わる', async () => {
    const s = setup([])
    await begin(s.state().start)
    await waitFor(() => expect(s.state().running).toBe(false))
    expect(s.asked).toEqual([])
    expect(s.state()).toMatchObject({ done: 0, total: 0, lastError: null })
  })

  test('動いている間の 2 度目の start は、何もしない', async () => {
    const s = setup([1, 2])
    await begin(s.state().start)
    await begin(s.state().start)
    expect(s.load).toHaveBeenCalledTimes(1)
    expect(s.asked).toEqual([1])
  })

  test('外す（モーダルを閉じる）と止まる。いまの 1 件の答えの後、次を送らない', async () => {
    const s = setup([1, 2, 3])
    await begin(s.state().start)
    s.hook.unmount()
    await s.answer(ok())
    expect(s.asked).toEqual([1])
    expect(s.pendingCount()).toBe(0)
  })

  test('止めた後に、もう 1 度 start すると、初めから数える（前の回の送った印は持ち越さない）', async () => {
    const s = setup([1, 2])
    await begin(s.state().start)
    act(() => s.state().stop())
    await s.answer(ok('failed'))
    await waitFor(() => expect(s.state().running).toBe(false))
    await begin(s.state().start)
    expect(s.state()).toMatchObject({ running: true, done: 0, total: 2 })
    expect(s.asked).toEqual([1, 1])
    await s.answer(ok())
    await s.answer(ok())
    await waitFor(() => expect(s.state().running).toBe(false))
  })
})
