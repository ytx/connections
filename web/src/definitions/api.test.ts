import { describe, expect, test } from 'vitest'
import { createQueryClient } from '../app/queryClient'
import { placeKeys } from '../places/api'
import { afterDelete, afterSave } from './api'
import type { Detail } from './types'

// 定義を直す（保存、写し、取り込み、削除）と、場所の内容（graph）に入っている定義の名前やポートが古くなる。
// 開いている図（と、後で開く図）が取り直すよう、どの場所の graph も古い扱いにする
describe('定義を直した後の、問い合わせの無効化', () => {
  function clientWithGraphs() {
    const client = createQueryClient()
    client.setQueryData(placeKeys.graph(1), { place: { id: 1 } })
    client.setQueryData(placeKeys.graph(2), { place: { id: 2 } })
    client.setQueryData(placeKeys.list(), [])
    const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
    return { client, stale }
  }

  // 保存の応答（取り込み＝merge と、写し＝copy の後も、同じ afterSave を使う）
  const saved = { id: 5 } as Detail

  test('保存（作る、変える、写す、取り込む）の後：どの場所の graph も古い扱い。場所の一覧はそのまま', async () => {
    const { client, stale } = clientWithGraphs()
    await afterSave(client, saved)
    expect(stale(placeKeys.graph(1))).toBe(true)
    expect(stale(placeKeys.graph(2))).toBe(true)
    expect(stale(placeKeys.list())).toBe(false)
  })

  test('削除の後：どの場所の graph も古い扱い', async () => {
    const { client, stale } = clientWithGraphs()
    await afterDelete(client, 5)
    expect(stale(placeKeys.graph(1))).toBe(true)
    expect(stale(placeKeys.graph(2))).toBe(true)
    expect(stale(placeKeys.list())).toBe(false)
  })
})
