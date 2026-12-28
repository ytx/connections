import { onlineManager } from '@tanstack/react-query'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ApiFailure } from '../api/client'
import { createQueryClient, forgetUserData } from './queryClient'

const network = () => new ApiFailure({ status: 0, code: 'NETWORK', message: '', fields: {} })

describe('createQueryClient', () => {
  afterEach(() => {
    onlineManager.setOnline(true)
  })

  test('問い合わせは offlineFirst（ブラウザが「オフライン」と言っていても、1 回は取りに行く）。更新の既定は変えない', () => {
    const client = createQueryClient()
    expect(client.getDefaultOptions().queries?.networkMode).toBe('offlineFirst')
    expect(client.getDefaultOptions().mutations?.networkMode).toBeUndefined()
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
