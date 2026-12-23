import { describe, expect, test, vi } from 'vitest'
import { loadGoogleScript, renderGoogleButton } from './google'

type FakeScript = { src: string; async: boolean; onload: (() => void) | null; onerror: (() => void) | null }

function fakeDoc() {
  const scripts: FakeScript[] = []
  const doc = {
    createElement: () => ({ src: '', async: false, onload: null, onerror: null }) as FakeScript,
    head: { appendChild: (s: FakeScript) => void scripts.push(s) },
  }
  return { doc: doc as unknown as Document, scripts }
}

describe('loadGoogleScript', () => {
  test('2 回呼んでも script は 1 つ。src は GIS の URL', async () => {
    const { doc, scripts } = fakeDoc()
    const a = loadGoogleScript(doc)
    const b = loadGoogleScript(doc)
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://accounts.google.com/gsi/client')
    scripts[0].onload?.()
    await Promise.all([a, b])
    await loadGoogleScript(doc)
    expect(scripts).toHaveLength(1)
  })

  test('onerror で reject し、次に呼ぶと新しい要素で試す', async () => {
    const { doc, scripts } = fakeDoc()
    const a = loadGoogleScript(doc)
    scripts[0].onerror?.()
    await expect(a).rejects.toThrow()
    const b = loadGoogleScript(doc)
    expect(scripts).toHaveLength(2)
    scripts[1].onload?.()
    await b
  })
})

describe('renderGoogleButton', () => {
  function fakeGoogle() {
    const id = {
      initialize: vi.fn<(config: { client_id: string; callback: (r: { credential: string }) => void }) => void>(),
      renderButton: vi.fn(),
      disableAutoSelect: vi.fn(),
    }
    vi.stubGlobal('window', { google: { accounts: { id } } })
    return id
  }

  test('同じクライアント ID で 2 回呼ぶと、initialize は 1 回、renderButton は 2 回', () => {
    const id = fakeGoogle()
    const el = {} as HTMLElement
    renderGoogleButton(el, 'cid', () => {})
    renderGoogleButton(el, 'cid', () => {})
    expect(id.initialize).toHaveBeenCalledTimes(1)
    expect(id.initialize.mock.calls[0][0].client_id).toBe('cid')
    expect(id.renderButton).toHaveBeenCalledTimes(2)
  })

  test('コールバックは、最後に渡したものが呼ばれる', () => {
    const id = fakeGoogle()
    const first = vi.fn()
    const second = vi.fn()
    renderGoogleButton({} as HTMLElement, 'cid', first)
    renderGoogleButton({} as HTMLElement, 'cid', second)
    id.initialize.mock.calls[0][0].callback({ credential: 'tok' })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith('tok')
  })
})
