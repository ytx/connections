import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import RestoreForm from './RestoreForm'

const restored = { public_id: 'old000000001', has_key: true, is_admin: false }

function renderForm(props: { autoFocus?: boolean } = {}) {
  const onRestored = vi.fn()
  const onCancel = vi.fn()
  const r = renderWithProviders(<RestoreForm onRestored={onRestored} onCancel={onCancel} {...props} />)
  return {
    ...r,
    onRestored,
    onCancel,
    paste: () => screen.getByLabelText<HTMLTextAreaElement>('復元用のキーを貼る'),
    fileInput: () => screen.getByLabelText<HTMLInputElement>('復元用のキーのファイル'),
  }
}

// 読み終わる時を、テストが決められるファイル
function slowFile(name: string) {
  const file = new File(['x'], name, { type: 'text/plain' })
  let finish!: (body: string) => void
  Object.defineProperty(file, 'text', { value: () => new Promise<string>((res) => (finish = res)) })
  return { file, finish: (body: string) => finish(body) }
}

const NOT_KEY_FILE = '復元用のキーのファイルではありません'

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

  test('開くと、焦点は最初の欄（ファイル）。autoFocus={false} なら動かさない', () => {
    stubApi({})
    const r = renderForm()
    expect(r.fileInput()).toHaveFocus()
    r.unmount()
    const again = renderForm({ autoFocus: false })
    expect(again.fileInput()).not.toHaveFocus()
  })

  test('1,024 バイトを超えるファイルは、読まずに「復元用のキーのファイルではありません」', async () => {
    stubApi({})
    const r = renderForm()
    const big = new File(['a'.repeat(1025)], 'big.txt', { type: 'text/plain' })
    const read = vi.fn(() => Promise.resolve('cxk1_big'))
    Object.defineProperty(big, 'text', { value: read })
    await r.user.upload(r.fileInput(), big)
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_KEY_FILE)
    expect(read).not.toHaveBeenCalled()
    expect(r.paste().value).toBe('')
  })

  test('文字でないファイル（NUL などの制御文字がある）は、欄に入れずに、同じ文言', async () => {
    stubApi({})
    const r = renderForm()
    await r.user.type(r.paste(), 'cxk1_typed')
    await r.user.upload(r.fileInput(), new File(['cxk1_\u0000\u0001abc'], 'bin.txt', { type: 'text/plain' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_KEY_FILE)
    expect(r.paste().value).toBe('cxk1_typed')
  })

  test('ファイルの誤りは、貼る欄に打ち始めると消える', async () => {
    stubApi({})
    const r = renderForm()
    await r.user.upload(r.fileInput(), new File(['cxk1_\u0000abc'], 'bin.txt', { type: 'text/plain' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_KEY_FILE)
    await r.user.type(r.paste(), 'c')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('改行・タブ・復帰は、制御文字として断らない（前後は取る）', async () => {
    stubApi({})
    const r = renderForm()
    await r.user.upload(r.fileInput(), new File(['\tcxk1_ok\r\n'], 'connections-key.txt'))
    await waitFor(() => expect(r.paste().value).toBe('cxk1_ok'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('読み終える前に別のファイルを選んだら、古いほうの結果で上書きしない。選んだ後は、欄を空にする（同じファイルを選び直せる）', async () => {
    stubApi({})
    const r = renderForm()
    const first = slowFile('first.txt')
    const second = slowFile('second.txt')
    await r.user.upload(r.fileInput(), first.file)
    expect(r.fileInput().value).toBe('')
    await r.user.upload(r.fileInput(), second.file)
    second.finish('cxk1_second')
    await waitFor(() => expect(r.paste().value).toBe('cxk1_second'))
    first.finish('cxk1_first')
    await new Promise((res) => setTimeout(res, 0))
    expect(r.paste().value).toBe('cxk1_second')
  })

  test('キーは、問い合わせの覚え（mutation の variables）に残さない', async () => {
    stubApi({ 'POST /api/account/restore': () => failure(401, 'INVALID_KEY') })
    const r = renderForm()
    await r.user.type(r.paste(), 'cxk1_secretvalue')
    await r.user.click(screen.getByRole('button', { name: '復元する' }))
    await screen.findByRole('alert')
    const states = r.client.getMutationCache().getAll().map((m) => m.state)
    expect(JSON.stringify(states)).not.toContain('cxk1_secretvalue')
  })
})
