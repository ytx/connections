import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import RestoreForm from './RestoreForm'

const restored = { public_id: 'old000000001', has_key: true, is_admin: false }

function renderForm() {
  const onRestored = vi.fn()
  const onCancel = vi.fn()
  const r = renderWithProviders(<RestoreForm onRestored={onRestored} onCancel={onCancel} />)
  return { ...r, onRestored, onCancel, paste: () => screen.getByLabelText<HTMLTextAreaElement>('復元用のキーを貼る') }
}

describe('RestoreForm（復元の欄）', () => {
  test('貼った文字の前後の空白と改行を取って送り、成功したら onRestored', async () => {
    const calls = stubApi({ 'POST /api/account/restore': () => json({ user: restored }) })
    const r = renderForm()
    await r.user.type(r.paste(), '  cxk1_abc{Enter}  ')
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    await waitFor(() => expect(r.onRestored).toHaveBeenCalledWith(restored))
    expect(calls).toEqual([{ key: 'POST /api/account/restore', body: { key: 'cxk1_abc' } }])
  })

  test('ファイル（connections-key.txt）を選ぶと、中身を読んで送る', async () => {
    const calls = stubApi({ 'POST /api/account/restore': () => json({ user: restored }) })
    const r = renderForm()
    const file = new File(['cxk1_fromfile\r\n'], 'connections-key.txt', { type: 'text/plain' })
    const input = screen.getByLabelText<HTMLInputElement>('復元用のキーのファイル')
    expect(input).toHaveAttribute('type', 'file')
    await r.user.upload(input, file)
    await waitFor(() => expect(r.paste().value).toBe('cxk1_fromfile'))
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    await waitFor(() => expect(r.onRestored).toHaveBeenCalledWith(restored))
    expect(calls[0].body).toEqual({ key: 'cxk1_fromfile' })
  })

  test.each([
    [401, 'INVALID_KEY', 'キーが正しくありません'],
    [400, 'INVALID_KEY_FORMAT', 'キーの形が正しくありません'],
    [429, 'TOO_MANY_ATTEMPTS', '回数が多すぎます。しばらくしてから、試してください'],
  ])('合わなければ（%i %s）文言を出し、欄はそのまま', async (status, code, text) => {
    stubApi({ 'POST /api/account/restore': () => failure(status, code) })
    const r = renderForm()
    await r.user.type(r.paste(), 'cxk1_wrong')
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(r.paste().value).toBe('cxk1_wrong')
    expect(r.onRestored).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '復元する' })).not.toHaveAttribute('aria-disabled')
  })

  test('送っている間は aria-disabled で、2 度押しても 1 度だけ送る', async () => {
    let finish!: (res: Response) => void
    const calls = stubApi({ 'POST /api/account/restore': () => new Promise<Response>((res) => (finish = res)) })
    const r = renderForm()
    await r.user.type(r.paste(), 'cxk1_abc')
    const submit = screen.getByRole('button', { name: '復元する' })
    await r.user.click(submit)
    expect(submit).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(submit)
    expect(calls).toHaveLength(1)
    finish(json({ user: restored }))
    await waitFor(() => expect(r.onRestored).toHaveBeenCalledTimes(1))
  })

  test('「やめる」で onCancel', async () => {
    stubApi({})
    const r = renderForm()
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(r.onCancel).toHaveBeenCalled()
  })
})
