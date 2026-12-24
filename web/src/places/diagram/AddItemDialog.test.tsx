import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi, summaryOf } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { graphOf } from '../../test/places'
import AddItemDialog from './AddItemDialog'

const mine = [
  summaryOf({ id: 1, kind: 'device', maker: 'メーカー', model: 'PC-1', name: 'パソコン' }),
  summaryOf({ id: 2, kind: 'device', maker: 'メーカー', model: 'MON-27', name: 'モニター' }),
  summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 }),
]
const added = {
  item: { id: 9, definition_id: 2, name: '書斎のモニター', x: 120, y: -40, cable_length_cm: null },
  definition: { id: 2, kind: 'device', maker: 'メーカー', model: 'MON-27', name: 'モニター', cable_length_cm: null, ports: [] },
}

function renderDialog(handlers: Record<string, (body: unknown) => Response | Promise<Response>>) {
  const calls = stubApi(handlers)
  const onDone = vi.fn()
  const onCancel = vi.fn()
  const r = renderWithActions(graphOf(), (actions) => (
    <AddItemDialog actions={actions} position={() => ({ x: 120, y: -40 })} onDone={onDone} onCancel={onCancel} />
  ))
  return { ...r, calls, onDone, onCancel }
}

describe('AddItemDialog', () => {
  test('開くと、語の欄にフォーカス。語で絞れる（種類の印つき）', async () => {
    const r = renderDialog({ 'GET /api/definitions': () => json({ definitions: mine }) })
    const dialog = screen.getByRole('dialog', { name: '実物を置く' })
    expect(await within(dialog).findAllByRole('radio')).toHaveLength(3)
    expect(within(dialog).getByRole('textbox', { name: '定義を語で絞る' })).toHaveFocus()
    expect(within(dialog).getByRole('radio', { name: 'ケーブル HDMI ケーブル' })).toBeInTheDocument()
    await r.user.type(within(dialog).getByRole('textbox', { name: '定義を語で絞る' }), 'mon')
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1)
    expect(within(dialog).getByRole('radio', { name: '機器 メーカー MON-27 モニター' })).toBeInTheDocument()
    await r.user.clear(within(dialog).getByRole('textbox', { name: '定義を語で絞る' }))
    await r.user.type(within(dialog).getByRole('textbox', { name: '定義を語で絞る' }), 'ない語')
    expect(within(dialog).getByText('当てはまる定義がありません')).toBeInTheDocument()
  })

  test('選んで置く → 定義の id、名前、整数の位置を送る。終わったら onDone と取り直し', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => json(added, 201),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー MON-27 モニター' }))
    await r.user.type(screen.getByRole('textbox', { name: '名前（任意）' }), '書斎のモニター')
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    await waitFor(() => expect(r.onDone).toHaveBeenCalledTimes(1))
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toEqual({
      definition_id: 2,
      name: '書斎のモニター',
      x: 120,
      y: -40,
      cable_length_cm: null,
    })
    expect(r.refresh).toHaveBeenCalledTimes(1)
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
    await waitFor(() => expect(r.onDone).toHaveBeenCalled())
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toMatchObject({ definition_id: 1, name: null })
  })

  test('自分の定義が 0 件 → 文と、登録・探すへのリンク', async () => {
    renderDialog({ 'GET /api/definitions': () => json({ definitions: [] }) })
    expect(await screen.findByText('先に、定義を登録するか、ほかの人の定義を取り込んでください')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '定義を登録する' })).toHaveAttribute('href', '/definitions/new')
    expect(screen.getByRole('link', { name: '定義を探す' })).toHaveAttribute('href', '/catalog')
    expect(screen.queryByRole('button', { name: '置く' })).not.toBeInTheDocument()
  })

  test('409 TOO_MANY → 「この場所の実物は 300 個までです」。閉じない', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(409, 'TOO_MANY'),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
    expect(r.onDone).not.toHaveBeenCalled()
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

  test('欄の無い 422（cable_length_cm）も、ダイアログの中に出す', async () => {
    const r = renderDialog({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { cable_length_cm: '長さの誤り' }),
    })
    await r.user.click(await screen.findByRole('radio', { name: '機器 メーカー PC-1 パソコン' }))
    await r.user.click(screen.getByRole('button', { name: '置く' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('長さの誤り')
  })

  test('Esc と「やめる」で onCancel', async () => {
    const r = renderDialog({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await screen.findAllByRole('radio')
    await r.user.keyboard('{Escape}')
    expect(r.onCancel).toHaveBeenCalledTimes(1)
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(r.onCancel).toHaveBeenCalledTimes(2)
  })
})
