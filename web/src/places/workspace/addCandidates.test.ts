import { describe, expect, test } from 'vitest'
import { summaryOf } from '../../test/definitions'
import { addCandidates, GROUP_LIMIT, matchesWords } from './addCandidates'

const mine = [
  summaryOf({ id: 1, maker: 'Anker', model: 'A8381', name: 'USB ハブ' }),
  summaryOf({ id: 2, maker: 'メーカー', model: 'MON-27', name: 'モニター' }),
  summaryOf({ id: 3, maker: '', model: '', name: 'HDMI ケーブル', kind: 'cable' }),
]
const generic = (id: number, name: string) => summaryOf({ id, maker: '', model: '', name, mine: false, generic: true })
const other = (id: number, name: string) => summaryOf({ id, maker: 'ほか', model: '', name, mine: false })

describe('addCandidates', () => {
  test('空の言葉：自分の定義は全部、汎用は全部、みんなは無し（ほかに、は 0）', () => {
    const manyMine = Array.from({ length: 12 }, (_, i) => summaryOf({ id: i + 1, name: `機器 ${i + 1}` }))
    const catalog = [...Array.from({ length: 8 }, (_, i) => generic(100 + i, `汎用 ${i}`)), other(200, 'ほかの機器')]
    const c = addCandidates(manyMine, catalog, '')
    expect(c.mine).toEqual({ rows: manyMine, more: 0 })
    expect(c.generic.rows.map((d) => d.id)).toEqual([100, 101, 102, 103, 104, 105, 106, 107])
    expect(c.generic.more).toBe(0)
    expect(c.others).toEqual({ rows: [], more: 0 })
  })

  test('空白だけの言葉は、空と同じ', () => {
    const c = addCandidates(mine, [generic(100, 'HDMI'), other(200, 'x')], ' 　 ')
    expect(c.mine.rows).toHaveLength(3)
    expect(c.others.rows).toEqual([])
  })

  test('言葉あり：各群 5 件まで。それより多い分は more', () => {
    const manyMine = Array.from({ length: 7 }, (_, i) => summaryOf({ id: i + 1, name: `ハブ ${i + 1}` }))
    const catalog = [
      ...Array.from({ length: 6 }, (_, i) => generic(100 + i, `ハブ 汎用 ${i}`)),
      ...Array.from({ length: 9 }, (_, i) => other(200 + i, `ハブ ほか ${i}`)),
    ]
    const c = addCandidates(manyMine, catalog, 'ハブ')
    expect(GROUP_LIMIT).toBe(5)
    expect(c.mine.rows.map((d) => d.id)).toEqual([1, 2, 3, 4, 5])
    expect(c.mine.more).toBe(2)
    expect(c.generic.rows.map((d) => d.id)).toEqual([100, 101, 102, 103, 104])
    expect(c.generic.more).toBe(1)
    expect(c.others.rows.map((d) => d.id)).toEqual([200, 201, 202, 203, 204])
    expect(c.others.more).toBe(4)
  })

  test('自分の定義は、言葉で絞る（題名・メーカー・型番）。汎用とみんなは、サーバの答えを分けるだけ（絞らない）', () => {
    const catalog = [generic(100, 'LAN ケーブル'), other(200, 'スピーカー')]
    const c = addCandidates(mine, catalog, 'a8381')
    expect(c.mine.rows.map((d) => d.id)).toEqual([1])
    expect(c.generic.rows.map((d) => d.id)).toEqual([100])
    expect(c.others.rows.map((d) => d.id)).toEqual([200])
  })

  test('全角と半角、大文字と小文字を区別しない', () => {
    expect(addCandidates(mine, [], 'ａｎｋｅｒ').mine.rows.map((d) => d.id)).toEqual([1])
    expect(addCandidates(mine, [], 'hdmi').mine.rows.map((d) => d.id)).toEqual([3])
    expect(addCandidates(mine, [], 'ＭＯＮ－２７').mine.rows.map((d) => d.id)).toEqual([2])
    expect(addCandidates(mine, [], 'ﾓﾆﾀｰ').mine.rows.map((d) => d.id)).toEqual([2])
  })

  test('空白で区切った 2 語は、両方を含むもの（全角の空白でも区切る）', () => {
    expect(addCandidates(mine, [], 'anker ハブ').mine.rows.map((d) => d.id)).toEqual([1])
    expect(addCandidates(mine, [], 'anker　モニター').mine.rows).toEqual([])
    expect(addCandidates(mine, [], 'メーカー  27').mine.rows.map((d) => d.id)).toEqual([2])
  })

  test('みんなの定義に、自分の公開中の定義（mine）は入れない。取り込み済みの行（my_copy_ids）は出す', () => {
    const catalog = [
      generic(100, 'HDMI'),
      summaryOf({ id: 1, maker: 'Anker', model: 'A8381', name: 'USB ハブ', mine: true }),
      summaryOf({ id: 200, maker: 'ほか', name: 'HDMI 切替器', mine: false, my_copy_ids: [9] }),
    ]
    const c = addCandidates(mine, catalog, 'h')
    expect(c.others.rows.map((d) => d.id)).toEqual([200])
    expect(c.generic.rows.map((d) => d.id)).toEqual([100])
  })
})

describe('matchesWords', () => {
  test('言葉の全部を、題名に含むか', () => {
    expect(matchesWords(mine[0], 'USB anker')).toBe(true)
    expect(matchesWords(mine[0], 'USB モニター')).toBe(false)
    expect(matchesWords(mine[0], '')).toBe(true)
  })
})
