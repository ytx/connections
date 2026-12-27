import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { failure, json, signedIn, stubApi } from '../test/definitions'
import { expectUniqueNames } from '../test/names'
import { furnitureOf, graphOf, itemOf, onDiagram, roomOf } from '../test/places'
import { ManageHarness } from '../test/manage'
import { renderWithProviders } from '../test/render'
import { unloadPrevented } from '../test/unload'
import type { Graph } from './types'

function open(route: string) {
  return renderWithProviders(<ManageHarness />, { route, me: signedIn, root: true })
}

const rowsOf = (dialog: HTMLElement) => within(dialog).queryAllByRole('listitem')
const rowOf = (dialog: HTMLElement, name: string) => {
  const row = rowsOf(dialog).find((li) => within(li).queryByRole('button', { name }) !== null)
  if (!row) throw new Error(`行が無い: ${name}`)
  return row
}

afterEach(() => {
  document.getElementById('root')?.remove()
  localStorage.clear()
})

// 結線図が 3 枚（全体、テレビ、机）。2 番（テレビ）を見ている
const threeDiagrams = (over: Partial<Graph> = {}) =>
  graphOf({
    diagrams: [
      { id: 1, name: '全体' },
      { id: 2, name: 'テレビ' },
      { id: 3, name: '机' },
    ],
    diagram_items: [onDiagram(1), onDiagram(2, 300), onDiagram(1, 0, 0, 2)],
    ...over,
  })

describe('ManageModal（結線図）', () => {
  const dialog = () => screen.getByRole('dialog', { name: '結線図を管理' })
  const findDialog = () => screen.findByRole('dialog', { name: '結線図を管理' })

  test('見出しは「結線図を管理」。全部の行（名前のボタン、鉛筆、ごみ箱）。いま見ている行に ✓ と「いまの結線図」と aria-current。下に「新しい結線図」の欄', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(threeDiagrams()) })
    open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    const rows = rowsOf(d)
    expect(rows.map((li) => within(li).getAllByRole('button')[0].textContent)).toEqual(['全体', 'テレビ', '机'])
    const tv = within(rows[1]).getByRole('button', { name: 'テレビ' })
    expect(tv).toHaveAttribute('aria-current', 'true')
    expect(rows[1]).toHaveTextContent('いまの結線図')
    expect(rows[1].querySelector('.place-current svg')).toHaveAttribute('aria-hidden', 'true')
    for (const i of [0, 2]) {
      expect(within(rows[i]).getAllByRole('button')[0]).not.toHaveAttribute('aria-current')
      expect(rows[i]).not.toHaveTextContent('いまの結線図')
    }
    // 鉛筆とごみ箱は、アイコンだけ（名前と title に、どの図か）。ごみ箱は赤
    for (const name of ['全体の名前を変える', '全体を消す']) {
      const b = within(rows[0]).getByRole('button', { name })
      expect(b).toHaveAttribute('title', name)
      expect(b.textContent).toBe('')
    }
    expect(within(rows[0]).getByRole('button', { name: '全体を消す' })).toHaveClass('icon-button-danger')
    const add = within(d).getByRole('region', { name: '新しい結線図' })
    expect(within(add).getByRole('textbox', { name: '結線図の名前' })).toBeInTheDocument()
    expect(within(add).getByRole('button', { name: '結線図を作る' })).toBeInTheDocument()
    expectUniqueNames(rows[0].parentElement!)
  })

  test('ほかの図の名前を押すと、その図へ移って閉じる。いま見ている図の名前は、閉じるだけ', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(threeDiagrams()) })
    const r = open('/places/1/diagrams/2?only=usb&m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, '机')).getByRole('button', { name: '机' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/3?only=usb'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    r.unmount()
    document.getElementById('root')?.remove()

    const r2 = open('/places/1/diagrams/2?m=manage')
    const d2 = await findDialog()
    await waitFor(() => expect(rowsOf(d2)).toHaveLength(3))
    await r2.user.click(within(rowOf(d2, 'テレビ')).getByRole('button', { name: 'テレビ' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r2.path()).toBe('/places/1/diagrams/2')
  })

  test('名前を変える：鉛筆で、その行が欄に替わる（焦点、いまの名前）。保存すると送って、行の名前が変わり、焦点は鉛筆へ戻る', async () => {
    let renamed = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(threeDiagrams(renamed ? { diagrams: [{ id: 1, name: '全体' }, { id: 2, name: 'テレビのまわり' }, { id: 3, name: '机' }] } : {})),
      'PUT /api/diagrams/2': () => {
        renamed = true
        return json({ diagram: { id: 2, name: 'テレビのまわり' } })
      },
    })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, 'テレビ')).getByRole('button', { name: 'テレビの名前を変える' }))
    const input = within(rowsOf(d)[1]).getByRole('textbox', { name: '結線図の名前' })
    expect(input).toHaveFocus()
    expect(input).toHaveValue('テレビ')
    await r.user.clear(input)
    await r.user.type(input, 'テレビのまわり')
    await r.user.click(within(d).getByRole('button', { name: '保存する' }))
    expect(await within(d).findByRole('button', { name: 'テレビのまわり' })).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/diagrams/2')?.body).toEqual({ name: 'テレビのまわり' })
    expect(within(d).getByRole('status')).toHaveTextContent('名前を「テレビのまわり」に変えました')
    expect(within(d).getByRole('button', { name: 'テレビのまわりの名前を変える' })).toHaveFocus()
    expect(r.path()).toBe('/places/1/diagrams/2?m=manage')
  })

  test('名前を変える欄は、Esc で欄だけを閉じる（モーダルは開いたまま。焦点は鉛筆へ）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(threeDiagrams()) })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, '全体')).getByRole('button', { name: '全体の名前を変える' }))
    await r.user.keyboard('{Escape}')
    expect(dialog()).toBeInTheDocument()
    expect(within(d).queryByRole('button', { name: '保存する' })).not.toBeInTheDocument()
    expect(within(d).getByRole('button', { name: '全体の名前を変える' })).toHaveFocus()
  })

  test('消す：確かめの文（実物と結線は消えない）。やめると何も送らず、焦点はごみ箱へ。確定すると、行が減る（ほかの図なら、移らない）', async () => {
    let deleted = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(deleted ? threeDiagrams({ diagrams: [{ id: 2, name: 'テレビ' }, { id: 3, name: '机' }] }) : threeDiagrams()),
      'DELETE /api/diagrams/1': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, '全体')).getByRole('button', { name: '全体を消す' }))
    expect(within(d).getByText('結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）')).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.click(within(d).getByRole('button', { name: 'やめる' }))
    expect(within(d).getByRole('button', { name: '全体を消す' })).toHaveFocus()
    expect(calls.some((c) => c.key === 'DELETE /api/diagrams/1')).toBe(false)
    await r.user.click(within(rowOf(d, '全体')).getByRole('button', { name: '全体を消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    expect(within(d).getByRole('status')).toHaveTextContent('「全体」を消しました')
    expect(r.path()).toBe('/places/1/diagrams/2?m=manage')
    expect(dialog()).toBeInTheDocument()
  })

  test('いま見ている図を消すと、残りの先頭へ移り、モーダルは開いたまま（後の「閉じる」は、消えた図へ戻らない）', async () => {
    let deleted = false
    stubApi({
      'GET /api/places/1/graph': () => json(deleted ? threeDiagrams({ diagrams: [{ id: 1, name: '全体' }, { id: 3, name: '机' }] }) : threeDiagrams()),
      'DELETE /api/diagrams/2': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = open('/places/1/diagrams/2?only=usb&m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, 'テレビ')).getByRole('button', { name: 'テレビを消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?only=usb&m=manage'))
    expect(screen.getByRole('dialog', { name: '結線図を管理' })).toBeInTheDocument()
    const rows = rowsOf(screen.getByRole('dialog', { name: '結線図を管理' }))
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByRole('button', { name: '全体' })).toHaveAttribute('aria-current', 'true')
    await r.user.click(screen.getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1/diagrams/1?only=usb')
  })

  test('最後の 1 枚を消すと、入口へ移り、開いたまま（行は 0、「まだありません」。足す欄は使える：作ると、その図へ移って閉じる）', async () => {
    let state: 'one' | 'none' | 'created' = 'one'
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(state === 'one' ? graphOf() : state === 'none' ? graphOf({ diagrams: [], diagram_items: [] }) : graphOf({ diagrams: [{ id: 7, name: '新しい図' }], diagram_items: [] })),
      'DELETE /api/diagrams/1': () => {
        state = 'none'
        return json({ ok: true })
      },
      'POST /api/places/1/diagrams': () => {
        state = 'created'
        return json({ diagram: { id: 7, name: '新しい図' } }, 201)
      },
    })
    const r = open('/places/1/diagrams/1?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(1))
    await r.user.click(within(rowOf(d, '全体')).getByRole('button', { name: '全体を消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1?m=manage'))
    const after = screen.getByRole('dialog', { name: '結線図を管理' })
    expect(rowsOf(after)).toHaveLength(0)
    expect(within(after).getByText('まだありません')).toBeInTheDocument()
    await r.user.type(within(after).getByRole('textbox', { name: '結線図の名前' }), '新しい図')
    await r.user.click(within(after).getByRole('button', { name: '結線図を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/7'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/places/1/diagrams')?.body).toEqual({ name: '新しい図' })
  })

  test('足す：作ると、graph に足して、その図へ移って閉じる', async () => {
    const r = (() => {
      let created = false
      stubApi({
        'GET /api/places/1/graph': () => json(created ? threeDiagrams({ diagrams: [...threeDiagrams().diagrams, { id: 7, name: '居間' }] }) : threeDiagrams()),
        'POST /api/places/1/diagrams': () => {
          created = true
          return json({ diagram: { id: 7, name: '居間' } }, 201)
        },
      })
      return open('/places/1/diagrams/2?only=usb&m=manage')
    })()
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.type(within(d).getByRole('textbox', { name: '結線図の名前' }), '居間')
    await r.user.click(within(d).getByRole('button', { name: '結線図を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/7?only=usb'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(r.client.getQueryData<Graph>(['places', 1, 'graph'])?.diagrams.map((x) => x.id)).toContain(7)
  })

  test('足す：20 枚を超えると、その旨の文（閉じない）', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(threeDiagrams()),
      'POST /api/places/1/diagrams': () => failure(409, 'TOO_MANY'),
    })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.type(within(d).getByRole('textbox', { name: '結線図の名前' }), '居間')
    await r.user.click(within(d).getByRole('button', { name: '結線図を作る' }))
    expect(await within(d).findByRole('alert')).toHaveTextContent('1 つの場所の結線図は 20 枚までです')
    expect(r.path()).toBe('/places/1/diagrams/2?m=manage')
  })

  test('名前を変える（404。別の画面で消されていた）：落ちずに、文を出して一覧を読み直す。ほかの図なら、移らない', async () => {
    let n = 0
    stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? threeDiagrams() : threeDiagrams({ diagrams: [{ id: 2, name: 'テレビ' }, { id: 3, name: '机' }] })),
      'PUT /api/diagrams/1': () => failure(404, 'NOT_FOUND'),
    })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, '全体')).getByRole('button', { name: '全体の名前を変える' }))
    await r.user.click(within(d).getByRole('button', { name: '保存する' }))
    expect(await within(d).findByText('その結線図は見つかりません。ほかの画面で消された可能性があります')).toBeInTheDocument()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    expect(within(d).queryByRole('button', { name: '保存する' })).not.toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/2?m=manage')
  })

  test('いま見ている図を消す（404）：読み直して、残りの先頭へ移る。モーダルは開いたまま', async () => {
    let n = 0
    stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? threeDiagrams() : threeDiagrams({ diagrams: [{ id: 1, name: '全体' }, { id: 3, name: '机' }] })),
      'DELETE /api/diagrams/2': () => failure(404, 'NOT_FOUND'),
    })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.click(within(rowOf(d, 'テレビ')).getByRole('button', { name: 'テレビを消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/1?m=manage'))
    const after = screen.getByRole('dialog', { name: '結線図を管理' })
    expect(within(after).getByText('その結線図は見つかりません。ほかの画面で消された可能性があります')).toBeInTheDocument()
    expect(rowsOf(after)).toHaveLength(2)
  })

  test('書きかけ（新しい図の名前、名前を変える欄）があれば、閉じる前に確かめる。読み込み直しも、ブラウザの確かめを求める', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(threeDiagrams()) })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    expect(unloadPrevented()).toBe(false)
    await r.user.type(within(d).getByRole('textbox', { name: '結線図の名前' }), '居')
    expect(unloadPrevented()).toBe(true)
    await r.user.click(within(d).getByRole('button', { name: '閉じる' }))
    expect(within(d).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(within(d).getByRole('button', { name: '書き続ける' }))
    await r.user.clear(within(d).getByRole('textbox', { name: '結線図の名前' }))
    expect(unloadPrevented()).toBe(false)
    // 名前を変える欄：元と同じなら確かめない。違えば確かめる
    await r.user.click(within(rowOf(d, '机')).getByRole('button', { name: '机の名前を変える' }))
    const input = within(rowsOf(d)[2]).getByRole('textbox', { name: '結線図の名前' })
    await r.user.type(input, 'の上')
    await r.user.click(within(d).getByRole('button', { name: '閉じる' }))
    expect(within(d).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(within(d).getByRole('button', { name: '書きかけを捨てて閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  test('書きかけがあるまま、ほかの図の名前を押すと、移る前に確かめる', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(threeDiagrams()) })
    const r = open('/places/1/diagrams/2?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(3))
    await r.user.type(within(d).getByRole('textbox', { name: '結線図の名前' }), '居')
    await r.user.click(within(rowOf(d, '机')).getByRole('button', { name: '机' }))
    expect(within(d).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    expect(r.path()).toBe('/places/1/diagrams/2?m=manage')
    await r.user.click(within(d).getByRole('button', { name: '書きかけを捨てて閉じる' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/diagrams/3'))
  })
})

describe('ManageModal（部屋）', () => {
  const findDialog = () => screen.findByRole('dialog', { name: '部屋を管理' })
  const twoRooms = (over: Partial<Graph> = {}) => graphOf({ rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間', width_cm: 500, depth_cm: 350 })], ...over })

  test('見出しは「部屋を管理」。行に、名前と大きさ。いま見ている部屋に印。鉛筆は「名前と大きさを変える」', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(twoRooms()) })
    open('/places/1/plan/5?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    const rows = rowsOf(d)
    expect(rows[0]).toHaveTextContent('400 × 300 cm')
    expect(rows[1]).toHaveTextContent('500 × 350 cm')
    expect(within(rows[1]).getByRole('button', { name: '居間' })).toHaveAttribute('aria-current', 'true')
    expect(rows[1]).toHaveTextContent('いまの部屋')
    expect(within(rows[0]).getByRole('button', { name: '書斎の名前と大きさを変える' })).toBeInTheDocument()
    expect(within(rows[0]).getByRole('button', { name: '書斎を消す' })).toBeInTheDocument()
    const add = within(d).getByRole('region', { name: '新しい部屋' })
    expect(within(add).getByRole('textbox', { name: '部屋の名前' })).toBeInTheDocument()
    expect(within(add).getByRole('button', { name: '部屋を作る' })).toBeInTheDocument()
    expectUniqueNames(rows[0].parentElement!)
  })

  test('名前と大きさを変える：送って、行が変わる。焦点は鉛筆へ', async () => {
    const saved = roomOf({ id: 4, name: '仕事部屋', width_cm: 450, depth_cm: 300 })
    let done = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(done ? graphOf({ rooms: [saved, twoRooms().rooms[1]] }) : twoRooms()),
      'PUT /api/rooms/4': () => {
        done = true
        return json({ room: saved })
      },
    })
    const r = open('/places/1/plan/4?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    await r.user.click(within(rowOf(d, '書斎')).getByRole('button', { name: '書斎の名前と大きさを変える' }))
    const row = rowsOf(d)[0]
    expect(within(row).getByLabelText('部屋の名前')).toHaveFocus()
    await r.user.clear(within(row).getByLabelText('部屋の名前'))
    await r.user.type(within(row).getByLabelText('部屋の名前'), '仕事部屋')
    await r.user.clear(within(row).getByLabelText('幅（cm）'))
    await r.user.type(within(row).getByLabelText('幅（cm）'), '450')
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    expect(await within(d).findByRole('button', { name: '仕事部屋' })).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/rooms/4')?.body).toEqual({ name: '仕事部屋', width_cm: 450, depth_cm: 300 })
    expect(rowsOf(d)[0]).toHaveTextContent('450 × 300 cm')
    expect(within(d).getByRole('button', { name: '仕事部屋の名前と大きさを変える' })).toHaveFocus()
  })

  test('部屋を縮めて、中のものがはみ出す（422）→ 欄に文。欄は開いたまま', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(twoRooms()),
      'PUT /api/rooms/4': () => failure(422, 'VALIDATION', { depth_cm: '中のものが、はみ出します' }),
    })
    const r = open('/places/1/plan/4?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    await r.user.click(within(rowOf(d, '書斎')).getByRole('button', { name: '書斎の名前と大きさを変える' }))
    const row = rowsOf(d)[0]
    await r.user.clear(within(row).getByLabelText('奥行き（cm）'))
    await r.user.type(within(row).getByLabelText('奥行き（cm）'), '60')
    await r.user.click(within(row).getByRole('button', { name: '保存する' }))
    expect(await within(d).findByText('中のものが、はみ出します')).toBeInTheDocument()
    expect(within(row).getByLabelText('奥行き（cm）')).toHaveAccessibleDescription('中のものが、はみ出します')
  })

  test('いま見ている部屋を消す（確かめの文つき）→ 残りの先頭へ移り、開いたまま。家具は消え、置いてあった実物は「置いていない」に戻る', async () => {
    const graph: Graph = graphOf({
      rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間' })],
      furniture: [furnitureOf({ id: 8, room_id: 4 }), furnitureOf({ id: 9, room_id: 5 })],
      items: [itemOf({ room_id: 4, plan_x_cm: 100, plan_y_cm: 100 }), itemOf({ id: 2, definition_id: 2, room_id: 5, plan_x_cm: 50, plan_y_cm: 50 })],
    })
    let deleted = false
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(deleted ? { ...graph, rooms: [graph.rooms[1]], furniture: [graph.furniture[1]], items: [itemOf(), graph.items[1]] } : graph),
      'DELETE /api/rooms/4': () => {
        deleted = true
        return json({ ok: true })
      },
    })
    const r = open('/places/1/plan/4?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    await r.user.click(within(rowOf(d, '書斎')).getByRole('button', { name: '書斎を消す' }))
    expect(within(d).getByText('部屋を消すと、家具も消えます。置いてある実物は、置いていない状態に戻ります（実物と結線は残ります）')).toBeInTheDocument()
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5?m=manage'))
    expect(calls.map((c) => c.key)).toContain('DELETE /api/rooms/4')
    expect(screen.getByRole('dialog', { name: '部屋を管理' })).toBeInTheDocument()
    const cached = r.client.getQueryData<Graph>(['places', 1, 'graph'])
    expect(cached?.rooms.map((x) => x.id)).toEqual([5])
    expect(cached?.furniture.map((x) => x.id)).toEqual([9])
    expect(cached?.items.find((i) => i.id === 1)).toMatchObject({ room_id: null, plan_x_cm: null, plan_y_cm: null, rotation: 0, height_cm: null })
  })

  test('最後の 1 つを消す → 配置図の入口へ移り、開いたまま（行は 0。作ると、その部屋へ移って閉じる）', async () => {
    let state: 'one' | 'none' | 'created' = 'one'
    const created = roomOf({ id: 6, name: '寝室', width_cm: 300, depth_cm: 300 })
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: state === 'one' ? [roomOf({ id: 4 })] : state === 'none' ? [] : [created] })),
      'DELETE /api/rooms/4': () => {
        state = 'none'
        return json({ ok: true })
      },
      'POST /api/places/1/rooms': () => {
        state = 'created'
        return json({ room: created }, 201)
      },
    })
    const r = open('/places/1/plan/4?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(1))
    await r.user.click(within(rowOf(d, '書斎')).getByRole('button', { name: '書斎を消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan?m=manage'))
    const after = screen.getByRole('dialog', { name: '部屋を管理' })
    expect(rowsOf(after)).toHaveLength(0)
    expect(within(after).getByText('まだありません')).toBeInTheDocument()
    await r.user.type(within(after).getByLabelText('部屋の名前'), '寝室')
    await r.user.type(within(after).getByLabelText('幅（cm）'), '300')
    await r.user.type(within(after).getByLabelText('奥行き（cm）'), '300')
    await r.user.click(within(after).getByRole('button', { name: '部屋を作る' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/6'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/places/1/rooms')?.body).toEqual({ name: '寝室', width_cm: 300, depth_cm: 300 })
  })

  test('いま見ている部屋を消す（404）：読み直して、残りの先頭へ移る。モーダルは開いたまま', async () => {
    let n = 0
    stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? twoRooms() : graphOf({ rooms: [twoRooms().rooms[1]] })),
      'DELETE /api/rooms/4': () => failure(404, 'NOT_FOUND'),
    })
    const r = open('/places/1/plan/4?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    await r.user.click(within(rowOf(d, '書斎')).getByRole('button', { name: '書斎を消す' }))
    await r.user.click(within(d).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(r.path()).toBe('/places/1/plan/5?m=manage'))
    const after = screen.getByRole('dialog', { name: '部屋を管理' })
    expect(within(after).getByText('その部屋は見つかりません。ほかの画面で消された可能性があります')).toBeInTheDocument()
    expect(rowsOf(after)).toHaveLength(1)
  })

  test('名前と大きさを変える（404）：落ちずに、文を出して一覧を読み直す', async () => {
    let n = 0
    stubApi({
      'GET /api/places/1/graph': () => json(++n === 1 ? twoRooms() : graphOf({ rooms: [twoRooms().rooms[1]] })),
      'PUT /api/rooms/4': () => failure(404, 'NOT_FOUND'),
    })
    const r = open('/places/1/plan/5?m=manage')
    const d = await findDialog()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(2))
    await r.user.click(within(rowOf(d, '書斎')).getByRole('button', { name: '書斎の名前と大きさを変える' }))
    await r.user.click(within(d).getByRole('button', { name: '保存する' }))
    expect(await within(d).findByText('その部屋は見つかりません。ほかの画面で消された可能性があります')).toBeInTheDocument()
    await waitFor(() => expect(rowsOf(d)).toHaveLength(1))
    expect(r.path()).toBe('/places/1/plan/5?m=manage')
  })
})
