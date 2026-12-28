import { afterEach, describe, expect, test, vi } from 'vitest'
import { getCachedAt, noteResponse, subscribeCachedAt } from './offline'

describe('offline（控えを使っているか）', () => {
  afterEach(() => {
    noteResponse(null)
  })

  test('はじめは null。ヘッダの値を入れると、その値になり、null で戻る', () => {
    expect(getCachedAt()).toBeNull()
    noteResponse('2026-12-27T01:02:03.000Z')
    expect(getCachedAt()).toBe('2026-12-27T01:02:03.000Z')
    noteResponse(null)
    expect(getCachedAt()).toBeNull()
  })

  test('値が変わったときだけ知らせる', () => {
    const listener = vi.fn()
    const stop = subscribeCachedAt(listener)
    noteResponse(null)
    expect(listener).not.toHaveBeenCalled()
    noteResponse('2026-12-27T01:02:03.000Z')
    noteResponse('2026-12-27T01:02:03.000Z')
    expect(listener).toHaveBeenCalledTimes(1)
    noteResponse('2026-12-28T00:00:00.000Z')
    noteResponse(null)
    expect(listener).toHaveBeenCalledTimes(3)
    stop()
    noteResponse('2026-12-27T01:02:03.000Z')
    expect(listener).toHaveBeenCalledTimes(3)
  })
})
