import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { ApiFailure } from '../api/client'
import DefinitionForm from './DefinitionForm'
import { emptyForm, newPort, type FormState } from './form'
import type { DefinitionInput } from './types'

function setup(initial: FormState = emptyForm()) {
  const onSubmit = vi.fn<(input: DefinitionInput) => void>()
  const onReload = vi.fn()
  const props = { initial, submitLabel: '登録する', busy: false, error: null as unknown, onSubmit, onReload }
  const r = render(<DefinitionForm {...props} />)
  const rerenderWith = (over: Partial<typeof props>) => r.rerender(<DefinitionForm {...props} {...over} />)
  return { ...r, user: userEvent.setup(), onSubmit, onReload, rerenderWith }
}

const failure = (status: number, code: string, fields: Record<string, string> = {}) =>
  new ApiFailure({ status, code, message: 'x', fields })

describe('DefinitionForm', () => {
  test('製品名を空のまま保存すると、「名前を入れてください」が欄の下に出て、送らない。その欄にフォーカス', async () => {
    const r = setup()
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    const name = screen.getByLabelText('製品名')
    expect(name).toHaveAccessibleDescription('名前を入れてください')
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveFocus()
    expect(r.onSubmit).not.toHaveBeenCalled()
  })

  test('数字でない大きさは、その欄の下に「数字で入れてください」。送らない', async () => {
    const r = setup()
    await r.user.type(screen.getByLabelText('製品名'), 'ハブ')
    await r.user.type(screen.getByLabelText('奥行き（cm）'), 'abc')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(screen.getByLabelText('奥行き（cm）')).toHaveAccessibleDescription('数字で入れてください')
    expect(screen.getByLabelText('奥行き（cm）')).toHaveFocus()
    expect(r.onSubmit).not.toHaveBeenCalled()
  })

  test('種類をケーブルにすると長さの欄が出る。機器に戻すと消え、送る値は null', async () => {
    const r = setup()
    expect(screen.queryByLabelText('ケーブルの長さ（cm）')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('radio', { name: 'ケーブル' }))
    await r.user.type(screen.getByLabelText('ケーブルの長さ（cm）'), '１５０')
    await r.user.click(screen.getByRole('radio', { name: '機器' }))
    expect(screen.queryByLabelText('ケーブルの長さ（cm）')).not.toBeInTheDocument()
    await r.user.type(screen.getByLabelText('製品名'), 'ハブ')
    await r.user.type(screen.getByLabelText('幅（cm）'), '12.5')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(r.onSubmit).toHaveBeenCalledTimes(1)
    expect(r.onSubmit.mock.calls[0][0]).toMatchObject({
      kind: 'device',
      name: 'ハブ',
      width_cm: 12.5,
      depth_cm: null,
      cable_length_cm: null,
    })
  })

  test('ポートを 2 個足して入力し、保存すると、その ports で送る', async () => {
    const r = setup()
    await r.user.type(screen.getByLabelText('製品名'), 'モニタ')
    await r.user.click(screen.getByRole('button', { name: 'ポートを足す' }))
    // 足した行の表示名にフォーカスが移る
    expect(screen.getByLabelText('ポート 1 の表示名')).toHaveFocus()
    await r.user.keyboard('HDMI 1')
    await r.user.selectOptions(screen.getByLabelText('ポート 1 の形'), 'HDMI')
    await r.user.selectOptions(screen.getByLabelText('ポート 1 のオスとメス'), 'メス')
    await r.user.type(screen.getByLabelText('ポート 1 の規格'), 'HDMI 2.1')
    await r.user.click(screen.getByRole('button', { name: 'ポートを足す' }))
    await r.user.type(screen.getByLabelText('ポート 2 の表示名'), '電源')
    await r.user.selectOptions(screen.getByLabelText('ポート 2 の形'), 'DC ジャック')
    await r.user.selectOptions(screen.getByLabelText('ポート 2 のオスとメス'), 'メス')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(r.onSubmit.mock.calls[0][0].ports).toEqual([
      { label: 'HDMI 1', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.1' },
      { label: '電源', shape: 'dc-barrel', gender: 'female', standard: '' },
    ])
  })

  test('複製、上へ、下へ、消す。動かしたボタンにフォーカスが付いていく', async () => {
    const ports = [{ ...newPort(), label: 'HDMI 1', shape: 'hdmi', gender: 'female' }, { ...newPort(), label: 'LAN' }]
    const r = setup({ ...emptyForm(), name: 'モニタ', ports })
    await r.user.click(screen.getByRole('button', { name: 'ポート 1 を複製' }))
    const labels = () => screen.getAllByLabelText(/^ポート \d+ の表示名$/).map((e) => (e as HTMLInputElement).value)
    expect(labels()).toEqual(['HDMI 1', 'HDMI 2', 'LAN'])
    expect(screen.getByLabelText('ポート 2 の表示名')).toHaveFocus()

    await r.user.click(screen.getByRole('button', { name: 'ポート 1 を下へ' }))
    expect(labels()).toEqual(['HDMI 2', 'HDMI 1', 'LAN'])
    expect(screen.getByRole('button', { name: 'ポート 2 を下へ' })).toHaveFocus()
    // キーボードだけで続けて動かす
    await r.user.keyboard('{Enter}')
    expect(labels()).toEqual(['HDMI 2', 'LAN', 'HDMI 1'])
    // 下端では「下へ」が押せないので、「上へ」にフォーカス
    expect(screen.getByRole('button', { name: 'ポート 3 を上へ' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'ポート 3 を下へ' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'ポート 1 を上へ' })).toBeDisabled()

    await r.user.click(screen.getByRole('button', { name: 'ポート 2 を消す' }))
    expect(labels()).toEqual(['HDMI 2', 'HDMI 1'])
    expect(screen.getByLabelText('ポート 2 の表示名')).toHaveFocus()

    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(r.onSubmit.mock.calls[0][0].ports.map((p) => p.label)).toEqual(['HDMI 2', 'HDMI 1'])
  })

  test('サーバの 422（ports.1.label）を渡すと、2 行目の表示名の下に文が出て、その欄にフォーカス', async () => {
    const ports = [{ ...newPort(), label: 'A' }, { ...newPort(), label: '' }]
    const r = setup({ ...emptyForm(), name: 'モニタ', ports })
    r.rerenderWith({ error: failure(422, 'VALIDATION', { 'ports.1.label': 'ポートの名前を入れてください' }) })
    const label = screen.getByLabelText('ポート 2 の表示名')
    expect(label).toHaveAccessibleDescription('ポートの名前を入れてください')
    expect(label).toHaveFocus()
    expect(screen.getByLabelText('ポート 1 の表示名')).not.toHaveAccessibleDescription()
  })

  test('欄に結び付かない 422 の文は、フォームの上に出す', async () => {
    const r = setup({ ...emptyForm(), name: 'モニタ' })
    r.rerenderWith({ error: failure(422, 'VALIDATION', { version: '版番号が正しくありません' }) })
    expect(screen.getByRole('alert')).toHaveTextContent('版番号が正しくありません')
  })

  test('409 なら、文と「読み込み直す」。入力は残る', async () => {
    const r = setup({ ...emptyForm(), name: '元の名前' })
    await r.user.clear(screen.getByLabelText('製品名'))
    await r.user.type(screen.getByLabelText('製品名'), '直した名前')
    r.rerenderWith({ error: failure(409, 'VERSION_CONFLICT') })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('ほかの画面で、この定義が変更されています。読み込み直してください')
    expect(screen.getByLabelText('製品名')).toHaveValue('直した名前')
    await r.user.click(within(alert).getByRole('button', { name: '読み込み直す' }))
    expect(r.onReload).toHaveBeenCalledTimes(1)
  })

  test('待つ間は、保存のボタンを押せない', () => {
    const r = setup()
    r.rerenderWith({ busy: true })
    expect(screen.getByRole('button', { name: '登録する' })).toBeDisabled()
  })
})
