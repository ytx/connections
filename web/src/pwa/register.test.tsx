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

// 待っている新しい版（ServiceWorker の代わり）。state を変えて statechange を出せる
class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installed'
  activate() {
    this.state = 'activated'
    this.dispatchEvent(new Event('statechange'))
  }
}

type FakeRegistration = { waiting: FakeWorker | null; update: ReturnType<typeof vi.fn> }

const reload = vi.fn()
let registration: FakeRegistration
// このタブを受け持っている Service Worker（null は、受け持たれていないタブ）
let controller: object | null

beforeEach(() => {
  vi.resetModules()
  sw.options = undefined
  sw.update.mockClear()
  reload.mockClear()
  vi.stubGlobal('location', { ...window.location, reload })
  registration = { waiting: new FakeWorker(), update: vi.fn(async () => undefined) }
  controller = {}
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      get controller() {
        return controller
      },
      getRegistration: async () => registration,
    },
  })
})

afterEach(() => {
  document.querySelectorAll('[data-pwa-slot]').forEach((el) => el.remove())
  delete (navigator as { serviceWorker?: unknown }).serviceWorker
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
})

async function load() {
  await import('./register')
  expect(sw.options).toBeDefined()
  const options = sw.options!
  act(() => options.onRegisteredSW!('/sw.js', registration as unknown as ServiceWorkerRegistration))
  return options
}

async function showBand(options: RegisterSWOptions) {
  act(() => options.onNeedRefresh!())
  return screen.findByRole('status')
}

const pressReload = () => userEvent.click(screen.getByRole('button', { name: '読み込み直す' }))

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('register', () => {
  test('読み込むと登録する。新しい版が待っていなければ、帯は出ない', async () => {
    await load()
    expect(screen.queryByRole('status')).toBeNull()
    expect(document.querySelector('[data-pwa-slot]')).toBeNull()
  })

  test('新しい版が待っていると、body の最後の置き場に帯が出る。押すと入れ替えを頼み、入れ替わったら読み込み直す', async () => {
    const options = await load()
    const band = await showBand(options)
    expect(band).toHaveTextContent('新しい版があります')
    expect(document.body.lastElementChild).toHaveAttribute('data-pwa-slot')
    expect(document.body.lastElementChild!.contains(band)).toBe(true)

    // 押すまでは、入れ替えも読み込み直しもしない
    expect(sw.update).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()

    await pressReload()
    expect(sw.update).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    act(() => options.onNeedReload!())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('ほかのタブで入れ替わっても、このタブは自分からは読み込み直さない。その後に押すと、読み込み直す', async () => {
    const options = await load()
    await showBand(options)
    // ほかのタブで押されて、待っていた版が有効になった（このタブの受け持ちも替わる）
    registration.waiting = null
    act(() => options.onNeedReload!())
    expect(reload).not.toHaveBeenCalled()
    expect(sw.update).not.toHaveBeenCalled()

    // 待っている版はもう無いので、入れ替えを頼まず、そのまま読み込み直す
    await pressReload()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('受け持たれていないタブでは、押すと入れ替えを頼み、新しい版が有効になったら読み込み直す', async () => {
    controller = null
    const options = await load()
    await showBand(options)
    const waiting = registration.waiting!
    await pressReload()
    expect(sw.update).toHaveBeenCalledTimes(1)
    // 受け持ちの替わり（onNeedReload）は、このタブには来ない
    expect(reload).not.toHaveBeenCalled()
    act(() => waiting.activate())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('知らせが 2 回来ても、帯は 1 つ', async () => {
    const options = await load()
    act(() => options.onNeedRefresh!())
    act(() => options.onNeedRefresh!())
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(1))
    expect(document.querySelectorAll('[data-pwa-slot]')).toHaveLength(1)
  })

  test('画面が前に戻ったとき（見える状態になったとき）に、新しい版を探す。通信が無くて失敗しても、何も出さない', async () => {
    await load()
    setVisibility('hidden')
    expect(registration.update).not.toHaveBeenCalled()
    registration.update.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    setVisibility('visible')
    expect(registration.update).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(screen.queryByRole('status')).toBeNull()
  })

  test('通信がない（控えを使っている）と、同じ置き場に、通信がない旨の帯が出る。通信が戻ると消える', async () => {
    await load()
    const { noteResponse } = await import('../api/offline')
    expect(document.querySelector('[data-pwa-slot]')).toBeNull()
    act(() => noteResponse(new Date(2026, 11, 27, 9, 5).toISOString()))
    const band = await screen.findByRole('status')
    expect(band).toHaveTextContent('通信がありません。12月27日 9時05分に取得した内容です')
    expect(document.body.lastElementChild).toHaveAttribute('data-pwa-slot')
    expect(document.body.lastElementChild!.contains(band)).toBe(true)
    act(() => noteResponse(null))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  })

  test('読み込んだときに、すでに控えを使っていれば、帯を出す', async () => {
    const { noteResponse } = await import('../api/offline')
    noteResponse('2026-12-27T01:02:03.000Z')
    await load()
    expect(await screen.findByRole('status')).toHaveTextContent('通信がありません。')
    act(() => noteResponse(null))
  })

  test('新しい版の帯と、通信がない旨の帯は、並んで出る（置き場は 1 つ）', async () => {
    const options = await load()
    const { noteResponse } = await import('../api/offline')
    await showBand(options)
    act(() => noteResponse('2026-12-27T01:02:03.000Z'))
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(2))
    expect(screen.getByRole('button', { name: '読み込み直す' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-pwa-slot]')).toHaveLength(1)
    act(() => noteResponse(null))
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(1))
    expect(screen.getByRole('status')).toHaveTextContent('新しい版があります')
  })
})
