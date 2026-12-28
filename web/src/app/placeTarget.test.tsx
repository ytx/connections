import { render } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Summary } from '../definitions/types'
import type { Outcome } from '../places/outcome'
import { announcePlaced, current, onPlaced, register, usePlaceTarget } from './placeTarget'

const ok = (): Promise<Outcome> => Promise.resolve({ ok: true })

afterEach(() => register(null))

function Page({ fn }: { fn: (d: Summary) => Promise<Outcome> }) {
  usePlaceTarget(fn)
  return null
}

describe('placeTarget（いま開いている図が、「置く」関数を届け出る所）', () => {
  test('register で届け出、current で読む。null で外す', () => {
    expect(current()).toBeNull()
    const fn = vi.fn(ok)
    register(fn)
    expect(current()).toBe(fn)
    register(null)
    expect(current()).toBeNull()
  })

  test('usePlaceTarget：開いている間だけ届け出る。描き直しで関数が替われば、新しい関数を呼ぶ。無くなれば外す', async () => {
    const first = vi.fn(ok)
    const second = vi.fn(ok)
    const r = render(<Page fn={first} />)
    const d = { id: 3 } as Summary
    await current()!(d)
    expect(first).toHaveBeenCalledWith(d)
    r.rerender(<Page fn={second} />)
    await current()!(d)
    expect(second).toHaveBeenCalledWith(d)
    r.unmount()
    expect(current()).toBeNull()
  })

  test('後から別のページが届け出ていたら、前のページが無くなっても、外さない', () => {
    const r = render(<Page fn={ok} />)
    const other = vi.fn(ok)
    register(other)
    r.unmount()
    expect(current()).toBe(other)
  })

  test('置いた知らせ：onPlaced で受け取る。戻り値で受け取るのをやめる', () => {
    const listener = vi.fn()
    const stop = onPlaced(listener)
    announcePlaced('USB ハブ')
    expect(listener).toHaveBeenCalledWith('USB ハブ')
    stop()
    announcePlaced('ほか')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
