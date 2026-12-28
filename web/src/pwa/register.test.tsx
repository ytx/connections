import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RegisterSWOptions } from 'virtual:pwa-register'

// registerSW に渡された options と、返した「入れ替える」関数を、テストから触れるように差し替える
const sw = vi.hoisted(() => ({
  options: undefined as RegisterSWOptions | undefined,
  update: vi.fn(async () => {}),
}))
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: RegisterSWOptions) => {
    sw.options = options
    return sw.update
  },
}))

const reload = vi.fn()

beforeEach(() => {
  vi.resetModules()
  sw.options = undefined
  sw.update.mockClear()
  reload.mockClear()
  vi.stubGlobal('location', { ...window.location, reload })
})

afterEach(() => {
  document.querySelectorAll('[data-pwa-slot]').forEach((el) => el.remove())
})

async function load() {
  await import('./register')
  expect(sw.options).toBeDefined()
  return sw.options!
}

describe('register', () => {
  test('読み込むと登録する。新しい版が待っていなければ、帯は出ない', async () => {
    await load()
    expect(screen.queryByRole('status')).toBeNull()
    expect(document.querySelector('[data-pwa-slot]')).toBeNull()
  })

  test('新しい版が待っていると、body の最後の置き場に帯が出る。押すと入れ替えを頼み、入れ替わったら読み込み直す', async () => {
    const options = await load()
    act(() => options.onNeedRefresh!())
    const band = await screen.findByRole('status')
    expect(band).toHaveTextContent('新しい版があります')
    expect(document.body.lastElementChild).toHaveAttribute('data-pwa-slot')
    expect(document.body.lastElementChild!.contains(band)).toBe(true)

    // 押すまでは、入れ替えも読み込み直しもしない
    expect(sw.update).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: '読み込み直す' }))
    expect(sw.update).toHaveBeenCalledTimes(1)
    act(() => options.onNeedReload!())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('ほかのタブで入れ替わっても、このタブは自分からは読み込み直さない', async () => {
    const options = await load()
    act(() => options.onNeedRefresh!())
    await screen.findByRole('status')
    act(() => options.onNeedReload!())
    expect(reload).not.toHaveBeenCalled()
    expect(sw.update).not.toHaveBeenCalled()
  })

  test('知らせが 2 回来ても、帯は 1 つ', async () => {
    const options = await load()
    act(() => options.onNeedRefresh!())
    act(() => options.onNeedRefresh!())
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(1))
    expect(document.querySelectorAll('[data-pwa-slot]')).toHaveLength(1)
  })
})
