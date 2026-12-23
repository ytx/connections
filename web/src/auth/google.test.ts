import { describe, expect, test } from 'vitest'
import { loadGoogleScript } from './google'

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
