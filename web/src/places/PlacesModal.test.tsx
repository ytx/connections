import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { noteResponse } from '../api/offline'
import { readLast, wasDeletedHere, writeLast } from '../app/lastOpened'
import { useModal } from '../app/useModal'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { graphOf, placeOf } from '../test/places'
import { expectUniqueNames } from '../test/names'
import { renderWithProviders } from '../test/render'
import { unloadPrevented } from '../test/unload'
import { placeKeys } from './keys'
import PlacesModal from './PlacesModal'

// 自宅（いまの場所。実物 3 個）と、事務所（実物 0 個。いちばん新しく変えた）
const two = () => [
  placeOf({ id: 1, name: '自宅', item_count: 3, updated_at: '2026-12-01T00:00:00Z' }),
  placeOf({ id: 2, name: '事務所', item_count: 0, updated_at: '2026-12-02T00:00:00Z' }),
]
const three = () => [...two(), placeOf({ id: 3, name: '実家', item_count: 1, updated_at: '2026-12-03T00:00:00Z' })]

// 本物の枠（AppShell の Modals）と同じく、?m=places のときだけ描く
function Harness() {
  const { current } = useModal()
  return current?.kind === 'places' ? <PlacesModal /> : null
}

const HERE = '/places/1/diagrams/3?m=places'

function open(route = HERE) {
  return renderWithProviders(<Harness />, { route, me: signedIn, root: true })
}

const dialog = () => screen.getByRole('dialog', { name: '場所' })

const rowOf = async (name: string) => {
  const items = await within(await screen.findByRole('dialog', { name: '場所' })).findAllByRole('listitem')
  const row = items.find((li) => within(li).queryByText(name) !== null)
  if (!row) throw new Error(`行が無い: ${name}`)
  return row
}

afterEach(() => {
  noteResponse(null)
  document.getElementById('root')?.remove()
  localStorage.clear()
})

describe('PlacesModal', () => {
  test('一覧は、名前（押すと移るボタン）と実物の数。いまの場所に印（aria-current と見える文字）。作る欄もある', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    open()
    expect(await screen.findByRole('dialog', { name: '場所' })).toBeInTheDocument()
    const items = await within(dialog()).findAllByRole('listitem')
    expect(items).toHaveLength(2)
    const home = within(items[0]).getByRole('button', { name: '自宅' })
    expect(home).toHaveAttribute('aria-current', 'true')
    expect(items[0]).toHaveTextContent('いまの場所')
    expect(items[0]).toHaveTextContent('実物 3 個')
    expect(within(items[1]).getByRole('button', { name: '事務所' })).not.toHaveAttribute('aria-current')
    expect(items[1]).not.toHaveTextContent('いまの場所')
    expect(items[1]).toHaveTextContent('実物 0 個')
    // 行ごとの、名前を変える・消す（どの場所かが分かる名前）
    expect(within(items[0]).getByRole('button', { name: '自宅の名前を変える' })).toBeInTheDocument()
    expect(within(items[1]).getByRole('button', { name: '事務所の名前を変える' })).toBeInTheDocument()
    expect(within(items[0]).getByRole('button', { name: '自宅を消す' })).toBeInTheDocument()
    expect(within(items[1]).getByRole('button', { name: '事務所を消す' })).toBeInTheDocument()
    expect(within(dialog()).getByRole('textbox', { name: '場所の名前' })).toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '場所を作る' })).toBeInTheDocument()
    expect(screen.queryByText('場所を作ると、機器を置いて、つなげます')).not.toBeInTheDocument()
    // 仮の入口（区切り 9 の Task 7 で消えた）は無い
    expect(within(dialog()).queryByRole('navigation', { name: '定義のページ' })).not.toBeInTheDocument()
    // 場所の一覧に、同じ名前のボタンが 2 つ無い
    expectUniqueNames(items[0].parentElement!)
  })

  test('場所の行ごとに、公開リンク（無ければ作るボタン、あれば URL）。行の中のボタンの名前は重ならない', async () => {
    const token = 'abcdefghijklmnopqrstuvwxyz012345'
    stubApi({ 'GET /api/places': () => json({ places: [two()[0], placeOf({ ...two()[1], share_token: token })] }) })
    open()
    const home = await rowOf('自宅')
    const office = await rowOf('事務所')
    expect(within(home).getByRole('button', { name: '自宅の公開リンクを作る' })).toBeInTheDocument()
    expect(within(home).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(office).getByRole('textbox', { name: '事務所の公開リンク' })).toHaveValue(`${location.origin}/s/${token}`)
    expect(within(office).queryByRole('button', { name: /公開リンクを作る/ })).not.toBeInTheDocument()
    expectUniqueNames(home.parentElement!)
  })

  test('URL が場所の外（定義のページ）なら、いまの場所の印は無い', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    open('/definitions?m=places')
    const items = await within(await screen.findByRole('dialog', { name: '場所' })).findAllByRole('listitem')
    for (const li of items) {
      expect(within(li).getAllByRole('button')[0]).not.toHaveAttribute('aria-current')
      expect(li).not.toHaveTextContent('いまの場所')
    }
  })

  test('0 件なら、案内の文と、作る欄', async () => {
    stubApi({ 'GET /api/places': () => json({ places: [] }) })
    open()
    expect(await screen.findByText('場所を作ると、機器を置いて、つなげます')).toBeInTheDocument()
    expect(within(dialog()).queryByRole('list')).not.toBeInTheDocument()
    expect(within(dialog()).getByRole('textbox', { name: '場所の名前' })).toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '場所を作る' })).toBeInTheDocument()
  })

  test('一覧の取得に失敗したら、文と「やり直す」。押すと取り直す', async () => {
    let fail = true
    stubApi({
      'GET /api/places': () => {
        if (fail) throw new TypeError('network')
        return json({ places: two() })
      },
    })
    const r = open()
    expect(await screen.findByText('サーバにつながりません')).toBeInTheDocument()
    fail = false
    await r.user.click(within(dialog()).getByRole('button', { name: 'やり直す' }))
    expect(await within(dialog()).findAllByRole('listitem')).toHaveLength(2)
  })

  // ---- 選ぶ

  test('ほかの場所を選ぶと、その場所の内容（graph）を読んでから、結線図の入口へ移り、モーダルを閉じる。移った先は、読んだものから描ける', async () => {
    const calls = stubApi({
      'GET /api/places': () => json({ places: two() }),
      'GET /api/places/2/graph': () => json(graphOf({ place: { id: 2, name: '事務所' } })),
    })
    const r = open()
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所' }))
    await waitFor(() => expect(r.path()).toBe('/places/2'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // 一覧は取り直さない（往復は graph の 1 回）
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places', 'GET /api/places/2/graph'])
    expect(r.client.getQueryData(placeKeys.graph(2))).toBeDefined()
  })

  test('いまの場所を選ぶと、移らずに、モーダルを閉じるだけ', async () => {
    const calls = stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    await r.user.click(within(await rowOf('自宅')).getByRole('button', { name: '自宅' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1/diagrams/3')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places'])
  })

  test('いまの場所を選んでも、書きかけがあれば、閉じる前に確かめる', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    await r.user.type(await within(await screen.findByRole('dialog')).findByRole('textbox', { name: '場所の名前' }), '倉')
    await r.user.click(within(await rowOf('自宅')).getByRole('button', { name: '自宅' }))
    expect(within(dialog()).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    expect(r.path()).toBe(HERE)
  })

  test('選んだ場所が、別のタブで消されていたら（404）、文を出して焦点を移し、一覧を取り直す。移らない', async () => {
    let lists = 0
    stubApi({
      'GET /api/places': () => {
        lists++
        return json({ places: lists === 1 ? two() : [two()[0]] })
      },
      'GET /api/places/2/graph': () => failure(404, 'NOT_FOUND'),
    })
    const r = open()
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所' }))
    const alert = await within(dialog()).findByRole('alert')
    expect(alert).toHaveTextContent('その場所は見つかりません。ほかの画面で消された可能性があります')
    await waitFor(() => expect(alert).toHaveFocus())
    await waitFor(() => expect(within(dialog()).getAllByRole('listitem')).toHaveLength(1))
    expect(r.path()).toBe(HERE)
  })

  test('選ぶときに、内容の読み込みが失敗したら（404 でない）、文を出す。移らない。一覧は残る', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'GET /api/places/2/graph': () => {
        throw new TypeError('network')
      },
    })
    const r = open()
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('サーバにつながりません')
    expect(r.path()).toBe(HERE)
    expect(within(dialog()).getAllByRole('listitem')).toHaveLength(2)
  })

  test('選んで読み込んでいる間は、閉じられず、ほかの操作もできない（aria-disabled）', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({
      'GET /api/places': () => json({ places: two() }),
      'GET /api/places/2/graph': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = open()
    const office = await rowOf('事務所')
    await r.user.click(within(office).getByRole('button', { name: '事務所' }))
    const close = within(dialog()).getByRole('button', { name: '閉じる' })
    await waitFor(() => expect(close).toHaveAttribute('aria-disabled', 'true'))
    await r.user.keyboard('{Escape}')
    expect(dialog()).toBeInTheDocument()
    const home = await rowOf('自宅')
    expect(within(home).getByRole('button', { name: '自宅' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(home).getByRole('button', { name: '自宅の名前を変える' })).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(within(home).getByRole('button', { name: '自宅の名前を変える' }))
    expect(within(home).queryByRole('textbox')).not.toBeInTheDocument()
    expect(calls.filter((c) => c.key.endsWith('/graph'))).toHaveLength(1)
    await act(async () => finish(json(graphOf({ place: { id: 2, name: '事務所' } }))))
    await waitFor(() => expect(r.path()).toBe('/places/2'))
  })

  test('消すのを送っている間に、ほかの場所の名前を押しても、移らず、モーダルが残る', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({
      'GET /api/places': () => json({ places: three() }),
      'DELETE /api/places/3': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = open()
    const row = await rowOf('実家')
    await r.user.click(within(row).getByRole('button', { name: '実家を消す' }))
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    const office = within(await rowOf('事務所')).getByRole('button', { name: '事務所' })
    await waitFor(() => expect(office).toHaveAttribute('aria-disabled', 'true'))
    await r.user.click(office)
    expect(calls.some((c) => c.key.endsWith('/graph'))).toBe(false)
    await act(async () => finish(json({ ok: true })))
    await waitFor(() => expect(within(dialog()).getByRole('status')).toHaveTextContent('「実家」を消しました'))
    expect(r.path()).toBe(HERE)
    expect(dialog()).toBeInTheDocument()
  })

  // ---- 作る

  test('作ると、モーダルを閉じて、その場所の結線図の入口へ移り、一覧を古い扱いにする', async () => {
    let lists = 0
    const calls = stubApi({
      'GET /api/places': () => {
        lists++
        return json({ places: lists === 1 ? two() : [...two(), placeOf({ id: 5, name: '倉庫' })] })
      },
      'POST /api/places': () => json({ place: placeOf({ id: 5, name: '倉庫' }) }, 201),
    })
    const r = open()
    await r.user.type(await within(await screen.findByRole('dialog')).findByRole('textbox', { name: '場所の名前' }), '倉庫')
    await r.user.click(within(dialog()).getByRole('button', { name: '場所を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/5'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/places')?.body).toEqual({ name: '倉庫' })
    await waitFor(() => expect(lists).toBe(2))
  })

  test('作るのが 422 なら、欄に文を出す。モーダルに残る', async () => {
    stubApi({
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places': () => json({ error: { code: 'VALIDATION', message: 'x', fields: { name: '名前を入れてください' } } }, 422),
    })
    const r = open()
    await r.user.click(await screen.findByRole('button', { name: '場所を作る' }))
    const input = within(dialog()).getByRole('textbox', { name: '場所の名前' })
    expect(await screen.findByText('名前を入れてください')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('名前を入れてください')
    expect(r.path()).toBe(HERE)
  })

  test('作るのが 403（サーバの防御に止められた）なら、言い回しを変える案内', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'POST /api/places': () => new Response('Forbidden', { status: 403 }),
    })
    const r = open()
    await r.user.type(await screen.findByRole('textbox', { name: '場所の名前' }), '<b>倉庫</b>')
    await r.user.click(within(dialog()).getByRole('button', { name: '場所を作る' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('言い回しを変えて試してください')
    expect(r.path()).toBe(HERE)
  })

  test('作るのが 409 TOO_MANY なら「場所は 20 個までです」。作る欄は残る', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'POST /api/places': () => failure(409, 'TOO_MANY'),
    })
    const r = open()
    await r.user.type(await screen.findByRole('textbox', { name: '場所の名前' }), '倉庫')
    await r.user.click(within(dialog()).getByRole('button', { name: '場所を作る' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('場所は 20 個までです')
    expect(within(dialog()).getByRole('textbox', { name: '場所の名前' })).toHaveValue('倉庫')
    expect(r.path()).toBe(HERE)
  })

  test('作るを続けて 2 回押しても、送るのは 1 回。送り終わるまで押せず（aria-disabled）、モーダルも閉じない', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({
      'GET /api/places': () => json({ places: [] }),
      'POST /api/places': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = open()
    await r.user.type(await screen.findByRole('textbox', { name: '場所の名前' }), '事務所')
    const button = within(dialog()).getByRole('button', { name: '場所を作る' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
    expect(calls.filter((c) => c.key === 'POST /api/places')).toHaveLength(1)
    // 送信中は、閉じるボタンも Esc も効かない（Modal の busy）
    expect(within(dialog()).getByRole('button', { name: '閉じる' })).toHaveAttribute('aria-disabled', 'true')
    await r.user.keyboard('{Escape}')
    expect(dialog()).toBeInTheDocument()
    await act(async () => finish(failure(409, 'TOO_MANY')))
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled'))
  })

  test('公開リンクを送っている間は、ほかの書き込みと同じく、モーダルを閉じず、ほかの行の操作も押せない', async () => {
    let finish!: (r: Response) => void
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'PUT /api/places/2/share': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = open()
    const office = await rowOf('事務所')
    await r.user.click(within(office).getByRole('button', { name: '事務所の公開リンクを作る' }))
    const close = within(dialog()).getByRole('button', { name: '閉じる' })
    await waitFor(() => expect(close).toHaveAttribute('aria-disabled', 'true'))
    await r.user.keyboard('{Escape}')
    expect(dialog()).toBeInTheDocument()
    expect(within(await rowOf('自宅')).getByRole('button', { name: '自宅の公開リンクを作る' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(await rowOf('自宅')).getByRole('button', { name: '自宅の名前を変える' })).toHaveAttribute('aria-disabled', 'true')
    await act(async () => finish(json({ token: 'abcdefghijklmnopqrstuvwxyz012345' })))
    await waitFor(() => expect(close).not.toHaveAttribute('aria-disabled'))
    expect(within(await rowOf('事務所')).getByRole('textbox', { name: '事務所の公開リンク' })).toBeInTheDocument()
  })

  // ---- 書きかけ

  test('新しい場所の名前に書きかけがあれば、Esc・閉じるボタンで確かめる。空なら、確かめずに閉じる', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const input = await within(await screen.findByRole('dialog')).findByRole('textbox', { name: '場所の名前' })
    await r.user.type(input, '倉')
    await r.user.keyboard('{Escape}')
    expect(within(dialog()).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(within(dialog()).getByRole('button', { name: '書き続ける' }))
    await r.user.click(within(dialog()).getByRole('button', { name: '閉じる' }))
    expect(within(dialog()).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(within(dialog()).getByRole('button', { name: '書き続ける' }))
    await r.user.clear(input)
    await r.user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1/diagrams/3')
  })

  test('書きかけがある間は、読み込み直し・タブを閉じるときに、ブラウザの確かめを求める', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const input = await within(await screen.findByRole('dialog')).findByRole('textbox', { name: '場所の名前' })
    expect(unloadPrevented()).toBe(false)
    await r.user.type(input, '倉')
    expect(unloadPrevented()).toBe(true)
    await r.user.clear(input)
    expect(unloadPrevented()).toBe(false)
  })

  test('名前を変える欄に、元と違う書きかけがあれば、閉じるボタンで確かめる', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.type(within(row).getByRole('textbox', { name: '新しい名前' }), 'の')
    await r.user.click(within(dialog()).getByRole('button', { name: '閉じる' }))
    expect(within(dialog()).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(within(dialog()).getByRole('button', { name: '書きかけを捨てて閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('名前を変える欄を開いただけ（元の名前のまま）なら、確かめずに閉じる', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    await r.user.click(within(await rowOf('自宅')).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.click(within(dialog()).getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('書きかけがあるまま、ほかの場所を選ぶと、移る前に確かめる。「書き続ける」なら移らず、「捨てて閉じる」なら移る', async () => {
    const calls = stubApi({
      'GET /api/places': () => json({ places: two() }),
      'GET /api/places/2/graph': () => json(graphOf({ place: { id: 2, name: '事務所' } })),
    })
    const r = open()
    await r.user.type(await within(await screen.findByRole('dialog')).findByRole('textbox', { name: '場所の名前' }), '倉')
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所' }))
    expect(within(dialog()).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    expect(r.path()).toBe(HERE)
    // 確かめの間は、移る先を読みにも行かない
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places'])
    await r.user.click(within(dialog()).getByRole('button', { name: '書き続ける' }))
    expect(r.path()).toBe(HERE)
    expect(within(dialog()).getByRole('textbox', { name: '場所の名前' })).toHaveValue('倉')
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所' }))
    await r.user.click(within(dialog()).getByRole('button', { name: '書きかけを捨てて閉じる' }))
    await waitFor(() => expect(r.path()).toBe('/places/2'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('名前を変える欄に書きかけがあるまま、ほかの場所を選んでも、移る前に確かめる', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'GET /api/places/2/graph': () => json(graphOf({ place: { id: 2, name: '事務所' } })),
    })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.type(within(row).getByRole('textbox', { name: '新しい名前' }), 'の')
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所' }))
    expect(within(dialog()).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    expect(r.path()).toBe(HERE)
  })

  // ---- 名前を変える

  test('名前を変える：その行が欄になり、保存すると PUT して、元の表示に戻る。モーダルの中に知らせる', async () => {
    let renamed = false
    const calls = stubApi({
      'GET /api/places': () => json({ places: renamed ? [placeOf({ id: 1, name: '実家', item_count: 3 }), two()[1]] : two() }),
      'PUT /api/places/1': () => {
        renamed = true
        return json({ place: placeOf({ id: 1, name: '実家', item_count: 3 }) })
      },
    })
    const r = open()
    const row = await rowOf('自宅')
    const status = within(dialog()).getByRole('status')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    const input = within(row).getByRole('textbox', { name: '新しい名前' })
    expect(input).toHaveValue('自宅')
    expect(input).toHaveFocus()
    // ほかの行は、そのまま
    expect(within(await rowOf('事務所')).getByRole('button', { name: '事務所' })).toBeInTheDocument()
    await r.user.clear(input)
    await r.user.type(input, '実家')
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    expect(await within(dialog()).findByRole('button', { name: '実家' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '新しい名前' })).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/places/1')?.body).toEqual({ name: '実家' })
    expect(status).toHaveTextContent('名前を「実家」に変えました')
    // 焦点は、名前を変えるボタンへ戻る
    expect(within(await rowOf('実家')).getByRole('button', { name: /の名前を変える$/ })).toHaveFocus()
  })

  test('名前を変えるのが 422 なら、その欄に文を出し、欄のまま', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'PUT /api/places/1': () =>
        json({ error: { code: 'VALIDATION', message: 'x', fields: { name: '名前は 60 文字以内で入れてください' } } }, 422),
    })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    const input = within(row).getByRole('textbox', { name: '新しい名前' })
    await waitFor(() => expect(input).toHaveAccessibleDescription('名前は 60 文字以内で入れてください'))
    expect(input).toHaveAttribute('aria-invalid', 'true')
    // 欄の上限は、サーバと同じ 60 文字
    expect(input).toHaveAttribute('maxLength', '60')
  })

  test('名前を変えるのが 403（サーバの防御）なら、その行に文を出す', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'PUT /api/places/1': () => new Response('Forbidden', { status: 403 }),
    })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('言い回しを変えて試してください')
  })

  test('名前を変える場所が、別のタブで消されていた（404）なら、文を出し、一覧を取り直す', async () => {
    let lists = 0
    stubApi({
      'GET /api/places': () => {
        lists++
        return json({ places: lists === 1 ? two() : [two()[0]] })
      },
      'PUT /api/places/2': () => failure(404, 'NOT_FOUND'),
    })
    const r = open()
    const row = await rowOf('事務所')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('その場所は見つかりません。ほかの画面で消された可能性があります')
    await waitFor(() => expect(within(dialog()).getAllByRole('listitem')).toHaveLength(1))
  })

  test('名前を変えるのを「やめる」・Esc で、送らずに元の表示に戻る。Esc はモーダルを閉じない', async () => {
    const calls = stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.type(within(row).getByRole('textbox', { name: '新しい名前' }), 'あ')
    await r.user.click(within(row).getByRole('button', { name: 'やめる' }))
    expect(within(row).getByRole('button', { name: '自宅' })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /の名前を変える$/ })).toHaveFocus()
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.type(within(row).getByRole('textbox', { name: '新しい名前' }), 'あ')
    await r.user.keyboard('{Escape}')
    expect(within(row).queryByRole('textbox', { name: '新しい名前' })).not.toBeInTheDocument()
    expect(dialog()).toBeInTheDocument()
    expect(screen.queryByText('書きかけがあります。閉じますか')).not.toBeInTheDocument()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places'])
  })

  test('名前を変える欄に書きかけがあるまま、別の行を開こうとしても、切り替えず、欄へ焦点を戻す。書きかけが無ければ切り替える', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const home = await rowOf('自宅')
    await r.user.click(within(home).getByRole('button', { name: '自宅の名前を変える' }))
    const input = within(home).getByRole('textbox', { name: '新しい名前' })
    await r.user.type(input, 'の')
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所の名前を変える' }))
    expect(input).toHaveFocus()
    expect(input).toHaveValue('自宅の')
    expect(screen.getAllByRole('textbox', { name: '新しい名前' })).toHaveLength(1)
    // 元の名前に戻すと、書きかけではないので、切り替わる
    await r.user.clear(input)
    await r.user.type(input, '自宅')
    await r.user.click(within(await rowOf('事務所')).getByRole('button', { name: '事務所を消す' }))
    expect(within(await rowOf('事務所')).getByText('この場所を消します')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '新しい名前' })).not.toBeInTheDocument()
  })

  test('名前を変える送信中は、モーダルを閉じられない（閉じるボタンが aria-disabled）', async () => {
    let finish!: (r: Response) => void
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'PUT /api/places/1': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: /の名前を変える$/ }))
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    const close = within(dialog()).getByRole('button', { name: '閉じる' })
    await waitFor(() => expect(close).toHaveAttribute('aria-disabled', 'true'))
    await r.user.click(close)
    expect(dialog()).toBeInTheDocument()
    await act(async () => finish(json({ place: placeOf({ id: 1, name: '自宅', item_count: 3 }) })))
    await waitFor(() => expect(close).not.toHaveAttribute('aria-disabled'))
  })

  // ---- 消す

  test('消す：実物の数を伝えて確かめてから消す。一覧を古い扱いにし、その場所の graph は捨てる。モーダルの中に知らせる', async () => {
    let removed = false
    const calls = stubApi({
      'GET /api/places': () => json({ places: removed ? [two()[0]] : two() }),
      'DELETE /api/places/2': () => {
        removed = true
        return json({ ok: true })
      },
    })
    const r = open()
    r.client.setQueryData(placeKeys.graph(1), graphOf())
    r.client.setQueryData(placeKeys.graph(2), graphOf({ place: { id: 2, name: '事務所' } }))
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '自宅を消す' }))
    expect(within(row).getByText('この場所の実物 3 個と、その結線も消えます')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.click(within(row).getByRole('button', { name: 'やめる' }))
    // ほかの場所（事務所）を消す。いまの場所ではないので、移らない
    const other = await rowOf('事務所')
    await r.user.click(within(other).getByRole('button', { name: '事務所を消す' }))
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)
    await r.user.click(within(other).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(within(dialog()).queryByRole('button', { name: '事務所' })).not.toBeInTheDocument())
    expect(within(dialog()).getAllByRole('listitem')).toHaveLength(1)
    expect(r.client.getQueryData(placeKeys.graph(2))).toBeUndefined()
    expect(r.client.getQueryData(placeKeys.graph(1))).toBeDefined()
    expect(within(dialog()).getByRole('status')).toHaveTextContent('「事務所」を消しました')
    expect(r.path()).toBe(HERE)
  })

  test('実物が 0 個の場所を消すときの確かめは「この場所を消します」', async () => {
    stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const row = await rowOf('事務所')
    await r.user.click(within(row).getByRole('button', { name: '事務所を消す' }))
    expect(within(row).getByText('この場所を消します')).toBeInTheDocument()
  })

  test('消すのを「やめる」・Esc で、送らない。Esc は確かめだけを閉じ、焦点は消すボタンへ', async () => {
    const calls = stubApi({ 'GET /api/places': () => json({ places: two() }) })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '自宅を消す' }))
    await r.user.click(within(row).getByRole('button', { name: 'やめる' }))
    expect(within(row).queryByText('この場所の実物 3 個と、その結線も消えます')).not.toBeInTheDocument()
    await r.user.click(within(row).getByRole('button', { name: '自宅を消す' }))
    await r.user.keyboard('{Escape}')
    expect(within(row).queryByText('この場所の実物 3 個と、その結線も消えます')).not.toBeInTheDocument()
    expect(within(row).getByRole('button', { name: '自宅を消す' })).toHaveFocus()
    expect(dialog()).toBeInTheDocument()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places'])
  })

  test('消すのに失敗したら、その行に文を出し、確かめの欄のまま', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'DELETE /api/places/1': () => {
        throw new TypeError('network')
      },
    })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '自宅を消す' }))
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('サーバにつながりません')
    expect(within(row).getByRole('button', { name: '削除を確定する' })).not.toHaveAttribute('aria-disabled')
  })

  test('いまの場所を消すと、残りのうち、いちばん新しく変えた場所の入口へ置き換えで移る。モーダルは開いたまま。cx.last から消える', async () => {
    let removed = false
    stubApi({
      'GET /api/places': () => json({ places: removed ? three().slice(1) : three() }),
      'DELETE /api/places/1': () => {
        removed = true
        return json({ ok: true })
      },
    })
    writeLast({ place: 1, view: 'diagram', id: 3 })
    const r = open()
    const row = await rowOf('自宅')
    await r.user.click(within(row).getByRole('button', { name: '自宅を消す' }))
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/3?m=places'))
    expect(dialog()).toBeInTheDocument()
    expect(readLast()).toBeNull()
    // 消した場所の頁へ「戻る」で着いたとき、入口へ送るために覚える
    expect(wasDeletedHere(1)).toBe(true)
    // 移った先が、いまの場所
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '実家' })).toHaveAttribute('aria-current', 'true'))
    expect(within(dialog()).getByRole('status')).toHaveTextContent('「自宅」を消しました')
  })

  test('ほかの場所を消しても、cx.last がいまの場所なら残す', async () => {
    stubApi({
      'GET /api/places': () => json({ places: two() }),
      'DELETE /api/places/2': () => json({ ok: true }),
    })
    writeLast({ place: 1, view: 'diagram', id: 3 })
    const r = open()
    const row = await rowOf('事務所')
    await r.user.click(within(row).getByRole('button', { name: '事務所を消す' }))
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(within(dialog()).getByRole('status')).toHaveTextContent('「事務所」を消しました'))
    expect(readLast()).toEqual({ place: 1, view: 'diagram', id: 3 })
  })

  test('最後の 1 つは、消すボタンが aria-disabled で、見える説明「最後の場所は消せません」。押しても確かめは開かない', async () => {
    const calls = stubApi({ 'GET /api/places': () => json({ places: [two()[0]] }) })
    const r = open()
    const row = await rowOf('自宅')
    const remove = within(row).getByRole('button', { name: '自宅を消す' })
    expect(remove).toHaveAttribute('aria-disabled', 'true')
    expect(remove).toHaveAccessibleDescription('最後の場所は消せません')
    expect(within(row).getByText('最後の場所は消せません')).toBeVisible()
    await r.user.click(remove)
    expect(within(row).queryByRole('button', { name: '削除を確定する' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)
  })

  test('サーバが 409 LAST_PLACE を返したら（別のタブで減っていた）、文を出し、一覧を取り直す', async () => {
    let lists = 0
    stubApi({
      'GET /api/places': () => {
        lists++
        // 事務所の id は、ほかの test で消していない 9（消した場所は、モジュールに覚えるため）
        const office = placeOf({ id: 9, name: '事務所' })
        return json({ places: lists === 1 ? [two()[0], office] : [office] })
      },
      'DELETE /api/places/9': () => failure(409, 'LAST_PLACE'),
    })
    const r = open()
    const row = await rowOf('事務所')
    await r.user.click(within(row).getByRole('button', { name: '事務所を消す' }))
    await r.user.click(within(row).getByRole('button', { name: '削除を確定する' }))
    const alert = await within(dialog()).findByRole('alert')
    expect(alert).toHaveTextContent('場所は、1 つ以上が要ります。最後の場所は消せません')
    // 確かめが閉じても、焦点は body に落ちず、文へ
    await waitFor(() => expect(alert).toHaveFocus())
    await waitFor(() => expect(within(dialog()).getAllByRole('listitem')).toHaveLength(1))
    expect(within(await rowOf('事務所')).getByRole('button', { name: '事務所を消す' })).toHaveAttribute('aria-disabled', 'true')
    // 消せなかった場所は、消した場所として覚えない
    expect(wasDeletedHere(9)).toBe(false)
  })

  // 通信がないとき（Service Worker が控えを返した。応答に X-Connections-Cached-At）
  const cachedJson = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'X-Connections-Cached-At': '2026-12-27T01:02:03.000Z' } })

  test('通信がないとき：場所の名前を押して移るだけ。足す、名前を変える、消す、公開リンクは出さない', async () => {
    const token = 'abcdefghijklmnopqrstuvwxyz012345'
    const calls = stubApi({
      'GET /api/places': () => cachedJson({ places: [two()[0], placeOf({ ...two()[1], share_token: token })] }),
      'GET /api/places/2/graph': () => cachedJson(graphOf({ place: { id: 2, name: '事務所' } })),
    })
    noteResponse('2026-12-27T01:02:03.000Z')
    const r = open()
    const home = await rowOf('自宅')
    const office = await rowOf('事務所')
    expect(within(home).getByRole('button', { name: '自宅' })).toHaveAttribute('aria-current', 'true')
    expect(home).toHaveTextContent('実物 3 個')
    for (const [row, name] of [
      [home, '自宅'],
      [office, '事務所'],
    ] as const) {
      expect(within(row).getAllByRole('button')).toHaveLength(1)
      expect(within(row).queryByRole('button', { name: `${name}の名前を変える` })).not.toBeInTheDocument()
      expect(within(row).queryByRole('button', { name: `${name}を消す` })).not.toBeInTheDocument()
      expect(within(row).queryByRole('textbox')).not.toBeInTheDocument()
      expect(within(row).queryByText(/公開リンク/)).not.toBeInTheDocument()
    }
    expect(within(dialog()).queryByRole('textbox', { name: '場所の名前' })).not.toBeInTheDocument()
    expect(within(dialog()).queryByRole('button', { name: '場所を作る' })).not.toBeInTheDocument()
    expect(within(dialog()).queryByRole('heading', { name: '新しい場所' })).not.toBeInTheDocument()
    expect(screen.queryByText('最後の場所は消せません')).not.toBeInTheDocument()
    // 選ぶと、控えから読んで移る
    await r.user.click(within(office).getByRole('button', { name: '事務所' }))
    await waitFor(() => expect(r.path()).toBe('/places/2'))
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places', 'GET /api/places/2/graph'])
  })

  test('通信がなく、場所が 0 件なら、作る欄を出さない', async () => {
    stubApi({ 'GET /api/places': () => cachedJson({ places: [] }) })
    noteResponse('2026-12-27T01:02:03.000Z')
    open()
    expect(await screen.findByRole('dialog', { name: '場所' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('読み込み中…')).not.toBeInTheDocument())
    expect(within(dialog()).queryByRole('textbox', { name: '場所の名前' })).not.toBeInTheDocument()
    expect(within(dialog()).queryByRole('button', { name: '場所を作る' })).not.toBeInTheDocument()
  })
})
