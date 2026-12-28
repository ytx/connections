import { MutationObserver, onlineManager } from '@tanstack/react-query'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ApiFailure } from '../api/client'
import { getCachedAt, noteResponse } from '../api/offline'
import { createQueryClient, forgetUserData } from './queryClient'

const network = () => new ApiFailure({ status: 0, code: 'NETWORK', message: '', fields: {} })

describe('createQueryClient', () => {
  afterEach(() => {
    onlineManager.setOnline(true)
  })

  test('問い合わせは offlineFirst（ブラウザが「オフライン」と言っていても、1 回は取りに行く）。更新は always', () => {
    const client = createQueryClient()
    expect(client.getDefaultOptions().queries?.networkMode).toBe('offlineFirst')
    expect(client.getDefaultOptions().mutations?.networkMode).toBe('always')
  })

  test('ブラウザが「オフライン」と言っている間の更新は、止めずに送り、すぐ失敗する。通信が戻っても、後から送らない', async () => {
    onlineManager.setOnline(false)
    const client = createQueryClient()
    const mutationFn = vi.fn(async () => {
      throw network()
    })
    const observer = new MutationObserver(client, { mutationFn })
    await expect(observer.mutate()).rejects.toBeInstanceOf(ApiFailure)
    expect(mutationFn).toHaveBeenCalledTimes(1)
    expect(client.getMutationCache().getAll().every((m) => !m.state.isPaused)).toBe(true)
    onlineManager.setOnline(true)
    await client.resumePausedMutations()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(mutationFn).toHaveBeenCalledTimes(1)
  })

  test('ブラウザが「オフライン」と言っていても、1 回は取りに行き、失敗したら、取り直しを待たずに誤りにする', async () => {
    onlineManager.setOnline(false)
    const client = createQueryClient()
    const queryFn = vi.fn(async () => {
      throw network()
    })
    await expect(client.fetchQuery({ queryKey: ['x'], queryFn, retryDelay: 0 })).rejects.toBeInstanceOf(ApiFailure)
    expect(queryFn).toHaveBeenCalledTimes(1)
  })

  test('通信があると言っているときは、つながらなければ 1 回だけ取り直す（これまでどおり）', async () => {
    const client = createQueryClient()
    const queryFn = vi.fn(async () => {
      throw network()
    })
    await expect(client.fetchQuery({ queryKey: ['x'], queryFn, retryDelay: 0 })).rejects.toBeInstanceOf(ApiFailure)
    expect(queryFn).toHaveBeenCalledTimes(2)
  })
})

describe('forgetUserData', () => {
  test('端末に残した API の応答（connections-api）も消す', () => {
    const del = vi.fn(async () => true)
    vi.stubGlobal('caches', { delete: del })
    forgetUserData(createQueryClient())
    expect(del).toHaveBeenCalledWith('connections-api')
  })

  test('控えを使っている印も消す（前の人の控えの帯を、次の人の画面に残さない）', () => {
    vi.stubGlobal('caches', { delete: vi.fn(async () => true) })
    noteResponse('2026-12-27T01:02:03.000Z')
    forgetUserData(createQueryClient())
    expect(getCachedAt()).toBeNull()
  })

  test('消すのに失敗しても、投げない（未処理の reject にもしない）', async () => {
    const del = vi.fn(async () => {
      throw new DOMException('denied', 'SecurityError')
    })
    vi.stubGlobal('caches', { delete: del })
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      expect(() => forgetUserData(createQueryClient())).not.toThrow()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  test('Cache API が無いブラウザでも、投げない', () => {
    vi.stubGlobal('caches', undefined)
    expect(() => forgetUserData(createQueryClient())).not.toThrow()
  })
})
