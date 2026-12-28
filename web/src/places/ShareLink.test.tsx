import { useQuery } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi, type Call } from '../test/definitions'
import { placeOf } from '../test/places'
import { renderWithProviders } from '../test/render'
import { placeKeys } from './keys'
import { listPlaces } from './placesApi'
import type { Place } from './placeTypes'
import ShareLink from './ShareLink'

// 合言葉（32 文字）
const TOKEN_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const TOKEN_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const urlOf = (token: string) => `${location.origin}/s/${token}`

// 場所のモーダルと同じく、場所の一覧の問い合わせから、場所の行（ここでは ShareLink だけ）を描く
function Harness() {
  const list = useQuery({ queryKey: placeKeys.list(), queryFn: listPlaces })
  const place = list.data?.[0]
  return place ? <ShareLink place={place} /> : null
}

function open(first: Place, handlers: Record<string, (body: unknown) => Response> = {}) {
  const calls = stubApi({ 'GET /api/places': () => json({ places: [first] }), ...handlers })
  const r = renderWithProviders(<Harness />)
  return { ...r, calls }
}

// 書き込みの要求（GET 以外）
const writes = (calls: Call[]) => calls.filter((c) => !c.key.startsWith('GET ')).map((c) => c.key)
const urlBox = () => screen.getByRole('textbox', { name: '自宅の公開リンク' })

// クリップボード（にせもの）。無い環境は undefined
function stubClipboard(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ShareLink', () => {
  test('リンクが無いとき：「公開リンクを作る」だけ。押すと PUT して、URL（読むだけの欄）と、写す・作り直す・無効にする', async () => {
    const r = open(placeOf(), { 'PUT /api/places/1/share': () => json({ token: TOKEN_A }) })
    const create = await screen.findByRole('button', { name: '自宅の公開リンクを作る' })
    expect(create).toHaveTextContent('公開リンクを作る')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await r.user.click(create)
    expect(await screen.findByRole('textbox', { name: '自宅の公開リンク' })).toHaveValue(urlOf(TOKEN_A))
    expect(urlBox()).toHaveAttribute('readonly')
    expect(writes(r.calls)).toEqual(['PUT /api/places/1/share'])
    expect(screen.getByRole('button', { name: '自宅の公開リンクを写す' })).toHaveTextContent('写す')
    expect(screen.getByRole('button', { name: '自宅の公開リンクを作り直す' })).toHaveTextContent('作り直す')
    expect(screen.getByRole('button', { name: '自宅の公開リンクを無効にする' })).toHaveTextContent('無効にする')
    expect(screen.queryByRole('button', { name: /公開リンクを作る/ })).not.toBeInTheDocument()
    // 場所の一覧の問い合わせを書き替える（取り直さない）
    expect(r.client.getQueryData<Place[]>(placeKeys.list())?.[0].share_token).toBe(TOKEN_A)
    expect(r.calls.filter((c) => c.key === 'GET /api/places')).toHaveLength(1)
  })

  test('写す：クリップボードに URL を書き、「写しました」と知らせる', async () => {
    const r = open(placeOf({ share_token: TOKEN_A }))
    await screen.findByRole('textbox', { name: '自宅の公開リンク' })
    const writeText = vi.fn(async () => {})
    stubClipboard(writeText)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('')
    await r.user.click(screen.getByRole('button', { name: '自宅の公開リンクを写す' }))
    expect(writeText).toHaveBeenCalledWith(urlOf(TOKEN_A))
    await waitFor(() => expect(status).toHaveTextContent('写しました'))
    expect(writes(r.calls)).toEqual([])
  })

  test('写せない環境（クリップボードが無い、断られた）では、欄を選んだ状態にする', async () => {
    const r = open(placeOf({ share_token: TOKEN_A }))
    await screen.findByRole('textbox', { name: '自宅の公開リンク' })
    stubClipboard(undefined)
    await r.user.click(screen.getByRole('button', { name: '自宅の公開リンクを写す' }))
    expect(urlBox()).toHaveFocus()
    expect(urlBox()).toHaveProperty('selectionStart', 0)
    expect(urlBox()).toHaveProperty('selectionEnd', urlOf(TOKEN_A).length)
    expect(screen.getByRole('status')).not.toHaveTextContent('写しました')

    urlBox().blur()
    stubClipboard(vi.fn(async () => Promise.reject(new Error('denied'))))
    await r.user.click(screen.getByRole('button', { name: '自宅の公開リンクを写す' }))
    await waitFor(() => expect(urlBox()).toHaveFocus())
    expect(urlBox()).toHaveProperty('selectionEnd', urlOf(TOKEN_A).length)
    expect(screen.getByRole('status')).not.toHaveTextContent('写しました')
  })

  test('作り直す：その場で確かめ（前のリンクは開けなくなる）、確定すると PUT して、URL が変わる', async () => {
    const r = open(placeOf({ share_token: TOKEN_A }), { 'PUT /api/places/1/share': () => json({ token: TOKEN_B }) })
    await screen.findByRole('textbox', { name: '自宅の公開リンク' })
    await r.user.click(screen.getByRole('button', { name: '自宅の公開リンクを作り直す' }))
    expect(screen.getByText('前のリンクは、開けなくなります')).toBeInTheDocument()
    expect(writes(r.calls)).toEqual([])
    const confirm = screen.getByRole('group', { name: '自宅の公開リンクを作り直す' })
    expect(within(confirm).getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.click(within(confirm).getByRole('button', { name: '作り直す' }))
    await waitFor(() => expect(urlBox()).toHaveValue(urlOf(TOKEN_B)))
    expect(writes(r.calls)).toEqual(['PUT /api/places/1/share'])
    expect(screen.queryByText('前のリンクは、開けなくなります')).not.toBeInTheDocument()
    expect(r.client.getQueryData<Place[]>(placeKeys.list())?.[0].share_token).toBe(TOKEN_B)
  })

  test('無効にする：その場で確かめ、確定すると DELETE して、「公開リンクを作る」に戻る', async () => {
    const r = open(placeOf({ share_token: TOKEN_A }), { 'DELETE /api/places/1/share': () => json({ ok: true }) })
    await screen.findByRole('textbox', { name: '自宅の公開リンク' })
    await r.user.click(screen.getByRole('button', { name: '自宅の公開リンクを無効にする' }))
    const confirm = screen.getByRole('group', { name: '自宅の公開リンクを無効にする' })
    expect(confirm).toHaveTextContent('前のリンクは、開けなくなります')
    await r.user.click(within(confirm).getByRole('button', { name: '無効にする' }))
    expect(await screen.findByRole('button', { name: '自宅の公開リンクを作る' })).toHaveFocus()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(writes(r.calls)).toEqual(['DELETE /api/places/1/share'])
    expect(r.client.getQueryData<Place[]>(placeKeys.list())?.[0].share_token).toBeNull()
  })

  test('「やめる」（と Esc）では、何も送らず、押したボタンへ焦点を戻す', async () => {
    const r = open(placeOf({ share_token: TOKEN_A }))
    await screen.findByRole('textbox', { name: '自宅の公開リンク' })
    const renew = screen.getByRole('button', { name: '自宅の公開リンクを作り直す' })
    await r.user.click(renew)
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.queryByText('前のリンクは、開けなくなります')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '自宅の公開リンクを作り直す' })).toHaveFocus()
    await r.user.click(screen.getByRole('button', { name: '自宅の公開リンクを無効にする' }))
    await r.user.keyboard('{Escape}')
    expect(screen.queryByText('前のリンクは、開けなくなります')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '自宅の公開リンクを無効にする' })).toHaveFocus()
    expect(writes(r.calls)).toEqual([])
    expect(urlBox()).toHaveValue(urlOf(TOKEN_A))
  })

  test('失敗したら、その場に文を出す（作る：つながらない。無効にする：見つからない）', async () => {
    const r = open(placeOf(), { 'PUT /api/places/1/share': () => failure(500, 'INTERNAL') })
    await r.user.click(await screen.findByRole('button', { name: '自宅の公開リンクを作る' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('エラーが起きました')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    r.unmount()

    const s = open(placeOf({ share_token: TOKEN_A }), { 'DELETE /api/places/1/share': () => failure(404, 'NOT_FOUND') })
    await s.user.click(await screen.findByRole('button', { name: '自宅の公開リンクを無効にする' }))
    await s.user.click(within(screen.getByRole('group', { name: '自宅の公開リンクを無効にする' })).getByRole('button', { name: '無効にする' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('見つかりません')
    // URL は、そのまま
    expect(urlBox()).toHaveValue(urlOf(TOKEN_A))
  })
})
