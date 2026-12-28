import { act, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { messageFor } from '../api/session'
import { meKey } from '../app/useMe'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { DEF_DRAFT, DRAFT_NOTICE, REASON_TEXT, readDraftState, requestDraft, useCreateDefinition, type DraftState } from './draft'

const DRAFT_KEY = 'POST /api/definitions/draft'

const draftBody = {
  kind: 'adapter',
  maker: 'Anker',
  model: 'A8381',
  name: 'USB-C ハブ',
  ports: [
    { label: '入力', shape: 'usb-c', gender: 'female', direction: 'in', standard: 'USB 3.2 Gen 1' },
    { label: '', shape: 'hdmi', gender: 'female', direction: 'out', standard: '' },
  ],
}

afterEach(() => vi.unstubAllGlobals())

describe('requestDraft（入力の文から、Claude に下書きを作ってもらう）', () => {
  test('文を本文 {text} で送り、下書きを登録の画面の形（FormState）にして返す', async () => {
    const calls = stubApi({ [DRAFT_KEY]: () => json({ draft: draftBody }) })
    const r = await requestDraft('Anker A8381')
    expect(calls).toEqual([{ key: DRAFT_KEY, body: { text: 'Anker A8381' } }])
    expect(r.reason).toBeUndefined()
    expect(r.draft).toMatchObject({
      kind: 'adapter',
      maker: 'Anker',
      model: 'A8381',
      name: 'USB-C ハブ',
      purchase_url: '',
      memo: '',
      width_cm: '',
      ports: [
        { label: '入力', shape: 'usb-c', gender: 'female', direction: 'in', standard: 'USB 3.2 Gen 1' },
        { label: '', shape: 'hdmi', gender: 'female', direction: 'out', standard: '' },
      ],
    })
    // 行を見分けるキーは、行ごとに違う。port_key は無い（新しいポート）
    const [a, b] = r.draft!.ports
    expect(a.key).not.toBe(b.key)
    expect(a.port_key).toBeUndefined()
  })

  test('製品名と型番が両方とも空なら、製品名に入力の文を入れる（どちらかが入っていれば、そのまま）', async () => {
    stubApi({ [DRAFT_KEY]: () => json({ draft: { ...draftBody, model: '', name: '' } }) })
    expect((await requestDraft('27 インチのモニター')).draft).toMatchObject({ model: '', name: '27 インチのモニター' })
    stubApi({ [DRAFT_KEY]: () => json({ draft: { ...draftBody, model: 'X-1', name: '' } }) })
    expect((await requestDraft('27 インチのモニター')).draft).toMatchObject({ model: 'X-1', name: '' })
  })

  test('知らない種類は既定に、文字でない項目は空に、ポートは 40 個まで。形の違うポート、知らない形・オスメス・向きのポートは捨てる', async () => {
    const ports = [...Array.from({ length: 45 }, (_, i) => ({ ...draftBody.ports[0], label: `p${i}` })), 'x']
    const bad = [
      { ...draftBody.ports[0], label: 'bad-direction', direction: 'up' },
      { ...draftBody.ports[0], label: 'bad-gender', gender: 'both' },
      { ...draftBody.ports[0], label: 'empty-gender', gender: '' },
      { ...draftBody.ports[0], label: 'bad-shape', shape: 'usb-z' },
    ]
    stubApi({
      [DRAFT_KEY]: () => json({ draft: { kind: 'robot', maker: 3, model: 'M', name: null, ports: [...bad, 'x', ...ports] } }),
    })
    const { draft } = await requestDraft('何か')
    expect(draft).toMatchObject({ kind: 'device', maker: '', model: 'M', name: '' })
    expect(draft!.ports).toHaveLength(40)
    expect(draft!.ports[0].label).toBe('p0')
    expect(draft!.ports.some((p) => p.label.startsWith('bad') || p.label === 'empty-gender')).toBe(false)
  })

  test.each(['unknown', 'refused', 'failed'] as const)('{draft: null, reason: %s} は、そのまま reason で返す', async (reason) => {
    stubApi({ [DRAFT_KEY]: () => json({ draft: null, reason }) })
    expect(await requestDraft('何か')).toEqual({ draft: null, reason })
  })

  test('429 DRAFT_LIMIT は limit、409 DRAFT_AI_OFF は off（誤りにしない）', async () => {
    stubApi({ [DRAFT_KEY]: () => failure(429, 'DRAFT_LIMIT') })
    expect(await requestDraft('何か')).toEqual({ draft: null, reason: 'limit' })
    stubApi({ [DRAFT_KEY]: () => failure(409, 'DRAFT_AI_OFF') })
    expect(await requestDraft('何か')).toEqual({ draft: null, reason: 'off' })
  })

  test('知らない形の答え（draft も reason も読めない）は failed', async () => {
    stubApi({ [DRAFT_KEY]: () => json({ draft: null, reason: 'other' }) })
    expect(await requestDraft('何か')).toEqual({ draft: null, reason: 'failed' })
    stubApi({ [DRAFT_KEY]: () => json({ draft: 'x' }) })
    expect(await requestDraft('何か')).toEqual({ draft: null, reason: 'failed' })
  })

  test('ほかの誤り（通信の失敗、422 など）は、投げる', async () => {
    stubApi({ [DRAFT_KEY]: () => failure(422, 'VALIDATION', { text: 'x' }) })
    await expect(requestDraft('何か')).rejects.toMatchObject({ error: { code: 'VALIDATION' } })
  })
})

describe('readDraftState（履歴の state から、登録の画面へ渡す下書きを読む）', () => {
  test('DEF_DRAFT のキーの {form, notice, place} を読む。無い・形が違えば null', () => {
    const value: DraftState = { form: { ...emptyLike(), name: 'x' }, notice: 'n', place: true }
    expect(readDraftState({ [DEF_DRAFT]: value })).toEqual(value)
    expect(readDraftState(null)).toBeNull()
    expect(readDraftState({ other: 1 })).toBeNull()
    expect(readDraftState({ [DEF_DRAFT]: { form: null, notice: null, place: true } })).toBeNull()
  })
})

function emptyLike() {
  return {
    kind: 'device' as const,
    maker: '',
    model: '',
    name: '',
    purchase_url: '',
    manual_url: '',
    memo: '',
    width_cm: '',
    depth_cm: '',
    height_cm: '',
    cable_length_cm: '',
    ports: [],
  }
}

// 作る道を呼ぶ部品。開いた後のパスと、履歴の state を見えるようにする
function Harness() {
  const create = useCreateDefinition()
  const location = useLocation()
  const navigate = useNavigate()
  const [done, setDone] = useState(0)
  const state = readDraftState(location.state)
  return (
    <>
      <button type="button" onClick={() => void create('Anker A8381', 'ai').then(() => setDone((n) => n + 1))}>
        AI
      </button>
      <button type="button" onClick={() => void create('Anker A8381', 'self').then(() => setDone((n) => n + 1))}>
        SELF
      </button>
      <button type="button" onClick={() => void navigate('/places/1/diagrams/2')}>
        MOVE
      </button>
      <button type="button" onClick={() => void navigate('/places/1/diagrams/1?m=settings')}>
        MODAL
      </button>
      <p data-testid="done">{done}</p>
      <p data-testid="state">{state ? JSON.stringify({ name: state.form.name, model: state.form.model, notice: state.notice, place: state.place }) : 'none'}</p>
    </>
  )
}

function renderHarness() {
  return renderWithProviders(<Harness />, { route: '/places/1/diagrams/1', me: signedIn })
}

const shownState = () => {
  const text = screen.getByTestId('state').textContent ?? 'none'
  return text === 'none' ? null : (JSON.parse(text) as Record<string, unknown>)
}

describe('useCreateDefinition（「作る」の行から、登録のモーダルを開く）', () => {
  test('自分で作る：?m=def-new を開き、製品名に入力の文。知らせは無く、置く（place: true）', async () => {
    const calls = stubApi({})
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'SELF' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=def-new'))
    expect(shownState()).toEqual({ name: 'Anker A8381', model: '', notice: null, place: true })
    expect(calls).toHaveLength(0)
  })

  test('Claude に作ってもらう：答えの下書きと、確かめての知らせで開く', async () => {
    stubApi({ [DRAFT_KEY]: () => json({ draft: draftBody }) })
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=def-new'))
    expect(shownState()).toEqual({ name: 'USB-C ハブ', model: 'A8381', notice: DRAFT_NOTICE, place: true })
  })

  test.each([
    ['unknown', () => json({ draft: null, reason: 'unknown' }), REASON_TEXT.unknown],
    ['refused', () => json({ draft: null, reason: 'refused' }), REASON_TEXT.refused],
    ['failed', () => json({ draft: null, reason: 'failed' }), REASON_TEXT.failed],
    ['通信の失敗', () => Promise.reject(new TypeError('network')), REASON_TEXT.failed],
  ])('%s：製品名だけ入れて開き、理由の 1 文', async (_, handler, text) => {
    stubApi({ [DRAFT_KEY]: handler })
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=def-new'))
    expect(shownState()).toEqual({ name: 'Anker A8381', model: '', notice: text, place: true })
  })

  test('WAF に止められた（403 で本文が HTML。BLOCKED）：製品名だけ入れて開き、言い回しを変えての文', async () => {
    stubApi({ [DRAFT_KEY]: () => new Response('<html><body>Forbidden</body></html>', { status: 403 }) })
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=def-new'))
    expect(shownState()).toEqual({ name: 'Anker A8381', model: '', notice: messageFor('BLOCKED'), place: true })
    expect(messageFor('BLOCKED')).toContain('言い回しを変えて試してください')
  })

  test.each([
    ['limit', () => failure(429, 'DRAFT_LIMIT'), REASON_TEXT.limit],
    ['off', () => failure(409, 'DRAFT_AI_OFF'), REASON_TEXT.off],
  ])('%s：製品名だけ入れて開き、理由の 1 文。me を取り直す', async (_, handler, text) => {
    stubApi({ [DRAFT_KEY]: handler, 'GET /api/me': () => json({ ...signedIn, user: { ...signedIn.user, draft_ai: false } }) })
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=def-new'))
    expect(shownState()).toEqual({ name: 'Anker A8381', model: '', notice: text, place: true })
    expect(r.client.getQueryState(meKey)?.isInvalidated).toBe(true)
  })

  test('理由の文', () => {
    expect(REASON_TEXT.unknown).toBe('Claude は、この製品を知りませんでした')
    expect(REASON_TEXT.failed).toBe('Claude に尋ねられませんでした')
    expect(REASON_TEXT.limit).toBe('今日は、これ以上、Claude に尋ねられません')
  })

  test.each([
    ['図を替えた', 'MOVE', '/places/1/diagrams/2'],
    ['モーダルを開いた', 'MODAL', '/places/1/diagrams/1?m=settings'],
  ])('待っている間に%s：答えが来ても、開かない（捨てる）', async (_, button, path) => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    stubApi({ [DRAFT_KEY]: () => gate.then(() => json({ draft: draftBody })) })
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await r.user.click(screen.getByRole('button', { name: button }))
    expect(r.path()).toBe(path)
    await act(async () => release())
    await waitFor(() => expect(screen.getByTestId('done')).toHaveTextContent('1'))
    expect(r.path()).toBe(path)
    expect(shownState()).toBeNull()
  })

  test('待っている間に、部品が無くなった：答えが来ても、開かない（ルーターは残したまま、部品だけを外す）', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const calls = stubApi({ [DRAFT_KEY]: () => gate.then(() => json({ draft: draftBody })) })
    function Toggle() {
      const [shown, setShown] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setShown(false)}>
            HIDE
          </button>
          {shown && <Harness />}
        </>
      )
    }
    const r = renderWithProviders(<Toggle />, { route: '/places/1/diagrams/1', me: signedIn })
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    await r.user.click(screen.getByRole('button', { name: 'HIDE' }))
    await act(async () => {
      release()
      await gate
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(r.path()).toBe('/places/1/diagrams/1')
  })

  test('待っている間に、入力を打ち直した（signal が止められた）：答えが来ても、開かない', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    stubApi({ [DRAFT_KEY]: () => gate.then(() => json({ draft: draftBody })) })
    const controller = new AbortController()
    function Aborting() {
      const create = useCreateDefinition()
      const [done, setDone] = useState(false)
      return (
        <>
          <button type="button" onClick={() => void create('Anker A8381', 'ai', controller.signal).then(() => setDone(true))}>
            AI
          </button>
          <p data-testid="done">{String(done)}</p>
        </>
      )
    }
    const r = renderWithProviders(<Aborting />, { route: '/places/1/diagrams/1', me: signedIn })
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    controller.abort()
    await act(async () => release())
    await waitFor(() => expect(screen.getByTestId('done')).toHaveTextContent('true'))
    expect(r.path()).toBe('/places/1/diagrams/1')
  })

  test('ログインが切れていた（401）：開かず、ログインしていない状態にする（ほかの要求と同じ）', async () => {
    stubApi({ [DRAFT_KEY]: () => failure(401, 'UNAUTHENTICATED') })
    const r = renderHarness()
    await r.user.click(screen.getByRole('button', { name: 'AI' }))
    await waitFor(() => expect(screen.getByTestId('done')).toHaveTextContent('1'))
    expect(r.path()).toBe('/places/1/diagrams/1')
    expect(r.client.getQueryData(meKey)).toMatchObject({ user: null })
  })
})
