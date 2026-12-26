// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { forgetLast, lastPath, readLast, rememberDeleted, useRememberLast, wasDeletedHere, writeLast, type Last } from './lastOpened'

// localStorage を、読む・書くたびに例外を投げるものに差し替える（使えない設定のブラウザ）
function stubBrokenStorage() {
  const fail = () => {
    throw new Error('SecurityError')
  }
  vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail, clear: fail })
}

describe('最後に開いていた図（cx.last）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  test('書いて読む（結線図・配置図、id あり・なし）', () => {
    const cases: Last[] = [
      { place: 3, view: 'diagram', id: 7 },
      { place: 3, view: 'plan', id: null },
      { place: 12, view: 'plan', id: 4 },
    ]
    for (const l of cases) {
      writeLast(l)
      expect(readLast()).toEqual(l)
    }
    expect(JSON.parse(localStorage.getItem('cx.last')!)).toEqual({ place: 12, view: 'plan', id: 4 })
  })

  test('forgetLast：覚えた図がその場所のときだけ消す。ほかの場所なら残す。使えなくても落ちない', () => {
    writeLast({ place: 3, view: 'diagram', id: 7 })
    forgetLast(4)
    expect(readLast()).toEqual({ place: 3, view: 'diagram', id: 7 })
    forgetLast(3)
    expect(readLast()).toBeNull()
    expect(localStorage.getItem('cx.last')).toBeNull()
    stubBrokenStorage()
    expect(() => forgetLast(3)).not.toThrow()
  })

  test('rememberDeleted・wasDeletedHere：この画面で消した場所だけを覚える（localStorage には書かない）', () => {
    expect(wasDeletedHere(41)).toBe(false)
    rememberDeleted(41)
    expect(wasDeletedHere(41)).toBe(true)
    expect(wasDeletedHere(42)).toBe(false)
    expect(localStorage.length).toBe(0)
  })

  test('無いときは null', () => {
    expect(readLast()).toBeNull()
  })

  test('壊れた JSON は null', () => {
    localStorage.setItem('cx.last', '{"place":')
    expect(readLast()).toBeNull()
  })

  test.each([
    ['null', 'null'],
    ['数', '3'],
    ['並び', '[3,"diagram",null]'],
    ['place が無い', '{"view":"diagram","id":null}'],
    ['place が文字', '{"place":"3","view":"diagram","id":null}'],
    ['place が 0', '{"place":0,"view":"diagram","id":null}'],
    ['place が小数', '{"place":1.5,"view":"diagram","id":null}'],
    ['知らない view', '{"place":3,"view":"list","id":null}'],
    ['id が無い', '{"place":3,"view":"diagram"}'],
    ['id が負', '{"place":3,"view":"plan","id":-1}'],
    ['id が文字', '{"place":3,"view":"plan","id":"4"}'],
  ])('知らない形（%s）は null', (_name, raw) => {
    localStorage.setItem('cx.last', raw)
    expect(readLast()).toBeNull()
  })

  test('localStorage が使えなくても、落ちない（読むと null、書いても何もしない）', () => {
    stubBrokenStorage()
    expect(readLast()).toBeNull()
    expect(() => writeLast({ place: 1, view: 'diagram', id: null })).not.toThrow()
  })

  test('行き先：結線図・配置図の、図・部屋か入口', () => {
    expect(lastPath({ place: 3, view: 'diagram', id: 7 })).toBe('/places/3/diagrams/7')
    expect(lastPath({ place: 3, view: 'diagram', id: null })).toBe('/places/3')
    expect(lastPath({ place: 3, view: 'plan', id: 4 })).toBe('/places/3/plan/4')
    expect(lastPath({ place: 3, view: 'plan', id: null })).toBe('/places/3/plan')
  })

  test('useRememberLast：値があれば書く。null のときは書かない。変わったら書き直す', () => {
    const { rerender } = renderHook(({ l }: { l: Last | null }) => useRememberLast(l), { initialProps: { l: null as Last | null } })
    expect(localStorage.getItem('cx.last')).toBeNull()
    rerender({ l: { place: 2, view: 'diagram', id: 5 } })
    expect(readLast()).toEqual({ place: 2, view: 'diagram', id: 5 })
    rerender({ l: { place: 2, view: 'plan', id: null } })
    expect(readLast()).toEqual({ place: 2, view: 'plan', id: null })
    // null に戻っても、前の値を消さない
    rerender({ l: null })
    expect(readLast()).toEqual({ place: 2, view: 'plan', id: null })
  })
})
