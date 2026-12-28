import { screen } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { ApiFailure } from '../../api/client'
import { renderWithProviders } from '../../test/render'
import { roomOf } from '../../test/places'
import type { RoomInput } from '../types'
import RoomForm from './RoomForm'

const apiFailure = (status: number, code: string, fields: Record<string, string> = {}) =>
  new ApiFailure({ status, code, message: 'x', fields })

const renderForm = (save: (input: RoomInput) => Promise<unknown>, room?: ReturnType<typeof roomOf>) =>
  renderWithProviders(<RoomForm room={room} submitLabel="部屋を作る" save={save} />)

const fill = async (r: ReturnType<typeof renderForm>, name: string, width: string, depth: string) => {
  await r.user.clear(screen.getByLabelText('部屋の名前'))
  if (name !== '') await r.user.type(screen.getByLabelText('部屋の名前'), name)
  await r.user.clear(screen.getByLabelText('幅（cm）'))
  if (width !== '') await r.user.type(screen.getByLabelText('幅（cm）'), width)
  await r.user.clear(screen.getByLabelText('奥行き（cm）'))
  if (depth !== '') await r.user.type(screen.getByLabelText('奥行き（cm）'), depth)
}

const SIZE_MESSAGE = '50 から 5000 の整数（cm）で入れてください'

describe('RoomForm', () => {
  test('欄の順は、名前 → 幅 → 奥行き。名前は 1 行（ひとりで）、幅と奥行きは、次の行に 2 つで並ぶ（同じ入れ物）', () => {
    renderForm(() => Promise.resolve())
    const [name, width, depth] = ['部屋の名前', '幅（cm）', '奥行き（cm）'].map((l) => screen.getByLabelText(l))
    expect(name.compareDocumentPosition(width) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(width.compareDocumentPosition(depth) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const row = width.closest('.room-form-sizes')
    expect(row).not.toBeNull()
    expect(row).toContainElement(depth)
    expect(row).not.toContainElement(name)
  })

  test('名前と大きさ（整数の cm）を送る。全角の数字も受ける。欄は inputMode="numeric"', async () => {
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => Promise.resolve())
    const r = renderForm(save)
    expect(screen.getByLabelText('幅（cm）')).toHaveAttribute('inputmode', 'numeric')
    expect(screen.getByLabelText('奥行き（cm）')).toHaveAttribute('inputmode', 'numeric')
    await fill(r, ' 書斎 ', '４００', '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(save).toHaveBeenCalledWith({ name: '書斎', width_cm: 400, depth_cm: 300 })
  })

  test('変えるときは、いまの名前と大きさが入っている', () => {
    renderForm(() => Promise.resolve(), roomOf({ name: '居間', width_cm: 500, depth_cm: 350 }))
    expect(screen.getByLabelText('部屋の名前')).toHaveValue('居間')
    expect(screen.getByLabelText('幅（cm）')).toHaveValue('500')
    expect(screen.getByLabelText('奥行き（cm）')).toHaveValue('350')
  })

  test('名前が空、幅が 49、奥行きが小数 → 送らずに、それぞれの欄に文', async () => {
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => Promise.resolve())
    const r = renderForm(save)
    await fill(r, '  ', '49', '300.5')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByLabelText('部屋の名前')).toHaveAccessibleDescription('名前を入れてください')
    expect(screen.getByLabelText('幅（cm）')).toHaveAccessibleDescription(SIZE_MESSAGE)
    expect(screen.getByLabelText('奥行き（cm）')).toHaveAccessibleDescription(SIZE_MESSAGE)
    expect(screen.getByLabelText('幅（cm）')).toHaveAttribute('aria-invalid', 'true')
  })

  test('5001 と、数字でないもの → 送らない', async () => {
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => Promise.resolve())
    const r = renderForm(save)
    await fill(r, '書斎', '5001', 'abc')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByLabelText('幅（cm）')).toHaveAccessibleDescription(SIZE_MESSAGE)
    expect(screen.getByLabelText('奥行き（cm）')).toHaveAccessibleDescription(SIZE_MESSAGE)
  })

  test('サーバの 422 の fields を、欄に出す（部屋を縮めて「中のものが、はみ出します」）', async () => {
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => Promise.reject(apiFailure(422, 'VALIDATION', { width_cm: '中のものが、はみ出します' })))
    const r = renderForm(save, roomOf())
    await fill(r, '書斎', '100', '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(await screen.findByText('中のものが、はみ出します')).toBeInTheDocument()
    expect(screen.getByLabelText('幅（cm）')).toHaveAccessibleDescription('中のものが、はみ出します')
    expect(screen.getByLabelText('奥行き（cm）')).not.toHaveAttribute('aria-invalid')
  })

  test('欄の無い誤り（fields.body）は、フォームの上に出す', async () => {
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => Promise.reject(apiFailure(422, 'VALIDATION', { body: '知らない項目があります' })))
    const r = renderForm(save)
    await fill(r, '書斎', '400', '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('知らない項目があります')
  })

  test('409（TOO_MANY）は「部屋は 20 個までです」', async () => {
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => Promise.reject(apiFailure(409, 'TOO_MANY')))
    const r = renderForm(save)
    await fill(r, '書斎', '400', '300')
    await r.user.click(screen.getByRole('button', { name: '部屋を作る' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('部屋は 20 個までです')
  })

  test('送信中は二重に送らない。ボタンは aria-disabled', async () => {
    let finish: () => void = () => {}
    const save = vi.fn<(input: RoomInput) => Promise<unknown>>(() => new Promise<void>((res) => (finish = res)))
    const r = renderForm(save)
    await fill(r, '書斎', '400', '300')
    const button = screen.getByRole('button', { name: '部屋を作る' })
    await r.user.click(button)
    await r.user.click(button)
    await r.user.keyboard('{Enter}')
    expect(save).toHaveBeenCalledTimes(1)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    finish()
    await vi.waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'))
  })

  test('やめる（ボタンと Esc）。送信中の Esc では、やめない', async () => {
    const onCancel = vi.fn()
    let finish: () => void = () => {}
    const r = renderWithProviders(
      <RoomForm room={roomOf()} submitLabel="保存する" save={() => new Promise<void>((res) => (finish = res))} onCancel={onCancel} />,
    )
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    screen.getByLabelText('部屋の名前').focus()
    await r.user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(2)
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    screen.getByLabelText('部屋の名前').focus()
    await r.user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(2)
    finish()
  })
})
