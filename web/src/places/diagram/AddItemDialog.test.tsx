import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { failure, json, stubApi, summaryOf } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { graphDefinitionOf, graphOf, itemOf } from '../../test/places'
import AddItemDialog from './AddItemDialog'

const mine = [
  summaryOf({ id: 1, kind: 'device', maker: 'メーカー', model: 'PC-1', name: 'パソコン' }),
  summaryOf({ id: 2, kind: 'device', maker: 'メーカー', model: 'MON-27', name: 'モニター' }),
  summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 }),
]
const added = {
  item: itemOf({ id: 9, definition_id: 2, name: '書斎のモニター' }),
  definition: graphDefinitionOf({ id: 2, model: 'MON-27', name: 'モニター', ports: [] }),
}

function renderDialog(handlers: Record<string, (body: unknown) => Response | Promise<Response>>) {
  const calls = stubApi(handlers)
  const r = renderWithActions(graphOf(), (actions) => <AddItemDialog actions={actions} position={() => ({ x: 120, y: -40 })} />)
  return { ...r, calls }
}

describe('AddItemDialog', () => {
  test('語で絞れる（種類の印つき）。開いても、フォーカスは動かさない（タブの中なので）', async () => {
    const r = renderDialog({ 'GET /api/definitions': () => json({ definitions: mine }) })
    const dialog = screen.getByRole('region', { name: '実物を置く' })
    expect(await within(dialog).findAllByRole('radio')).toHaveLength(3)
    expect(document.body).toHaveFocus()
    expect(within(dialog).getByRole('radio', { name: 'ケーブル HDMI ケーブル' })).toBeInTheDocument()
    await r.user.type(within(dialog).getByRole('textbox', { name: '定義を語で絞る' }), 'mon')
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1)
    expect(within(dialog).getByRole('radio', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    await r.user.clear(within(dialog).getByRole('textbox', { name: '定義を語で絞る' }))
    await r.user.type(within(dialog).getByRole('textbox', { name: '定義を語で絞る' }), 'ない語')
    expect(within(dialog).getByText('当てはまる定義がありません')).toBeInTheDocument()
  })

  test('汎用の定義から取り込んだ定義は、題名の後に「（汎用）」。同じ名前の、自分で登録した定義と見分けられる', async () => {
    const generic = summaryOf({ id: 4, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2, source: { id: 90, version: 1, latest_version: 1, has_update: false, generic: true } })
    const fromOthers = summaryOf({ id: 5, kind: 'device', maker: 'メーカー', model: 'TV-1', name: 'テレビ', source: { id: 91, version: 1, latest_version: 1, has_update: false, generic: false } })
    renderDialog({ 'GET /api/definitions': () => json({ definitions: [...mine, generic, fromOthers] }) })
    const dialog = screen.getByRole('region', { name: '実物を置く' })
    expect(await within(dialog).findByRole('radio', { name: 'ケーブル HDMI ケーブル（汎用）' })).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: 'ケーブル HDMI ケーブル' })).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: '機器 メーカー TV-1 テレビ' })).toBeInTheDocument()
  })

  test('選んで置く → 定義の id、名前、整数の位置を送る。終わったら取り直し、「置きました」。欄は空に戻り、続けて置ける', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => json(added, 201),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー MON-27 モニター' }))
    await r.user.type(screen.getByRole('textbox', { name: '名前（任意）' }), '書斎のモニター')
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(await within(screen.getByRole('region', { name: '実物を置く' })).findByRole('status')).toHaveTextContent('置きました：書斎のモニター')
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toEqual({
      diagram_id: 1,
      definition_id: 2,
      name: '書斎のモニター',
      x: 120,
      y: -40,
      cable_length_cm: null,
    })
    expect(r.refresh).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('textbox', { name: '名前（任意）' })).toHaveValue('')
    expect(screen.getByRole('radio', { name: '機器 メーカー MON-27 モニター' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: '置く' })).toBeInTheDocument()
  })

  test('名前が空なら null。定義を選ばずに置くと、選ぶように言う（送らない）', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => json(added, 201),
    })
    await screen.findAllByRole('radio')
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(screen.getByText('置く定義を選んでください')).toBeInTheDocument()
    expect(r.calls.filter((c) => c.key === 'POST /api/places/1/items')).toHaveLength(0)
    await r.user.click(screen.getByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    // 名前が無いときは、定義の題名で知らせる
    expect(await within(screen.getByRole('region', { name: '実物を置く' })).findByRole('status')).toHaveTextContent('置きました：メーカー PC-1 パソコン')
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toMatchObject({ definition_id: 1, name: null })
  })

  test('自分の定義が 0 件 → 文と、登録・探すへのリンク', async () => {
    renderDialog({ 'GET /api/definitions': () => json({ definitions: [] }) })
    expect(await screen.findByText('先に、定義を登録するか、ほかの人の定義を取り込んでください')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '定義を登録する' })).toHaveAttribute('href', '/definitions/new')
    expect(screen.getByRole('link', { name: '定義を探す' })).toHaveAttribute('href', '/catalog')
    expect(screen.queryByRole('button', { name: '置く' })).not.toBeInTheDocument()
  })

  test('409 TOO_MANY → 「この場所の実物は 300 個までです」。選んだ定義は残る', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(409, 'TOO_MANY'),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(await within(screen.getByRole('region', { name: '実物を置く' })).findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
    expect(screen.getByRole('radio', { name: '機器 メーカー PC-1 パソコン' })).toBeChecked()
    expect(within(screen.getByRole('region', { name: '実物を置く' })).getByRole('status')).toHaveTextContent('')
  })

  test('422 の名前の誤りは、名前の欄の下', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { name: '名前は 100 文字までです' }),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.type(screen.getByRole('textbox', { name: '名前（任意）' }), 'x')
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    const name = screen.getByRole('textbox', { name: '名前（任意）' })
    await waitFor(() => expect(name).toHaveAttribute('aria-invalid', 'true'))
    expect(name).toHaveAccessibleDescription('名前は 100 文字までです')
  })

  test('欄の無い 422（cable_length_cm）も、欄の中に出す', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { cable_length_cm: '長さの誤り' }),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(await within(screen.getByRole('region', { name: '実物を置く' })).findByRole('alert')).toHaveTextContent('長さの誤り')
  })
})
