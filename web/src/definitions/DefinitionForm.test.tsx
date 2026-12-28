import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { ApiFailure } from '../api/client'
import DefinitionForm from './DefinitionForm'
import { emptyForm, newPort, type FormState } from './form'
import type { DefinitionInput } from './types'

function setup(initial: FormState = emptyForm()) {
  const onSubmit = vi.fn<(input: DefinitionInput) => Promise<unknown>>(() => Promise.resolve())
  const onReload = vi.fn()
  const props = { initial, submitLabel: '登録する', error: null as unknown, onSubmit, onReload }
  const r = render(<DefinitionForm {...props} />)
  const rerenderWith = (over: Partial<typeof props>) => r.rerender(<DefinitionForm {...props} {...over} />)
  return { ...r, user: userEvent.setup(), onSubmit, onReload, rerenderWith }
}

const TOP_NOTE = '登録した定義は、あなただけが使えます。『みんなに公開する』を押して、確認を通ると、メモとリンクも含めて、ほかの人が探して見られます'
const MEMO_NOTE = '公開すると、メモも、ほかの人に見えます'
const NAME_HINT = '空なら、型番を名前として使います'
const LABEL_HINT = '空なら、形と向きから名前を作ります'

const failure = (status: number, code: string, fields: Record<string, string> = {}) =>
  new ApiFailure({ status, code, message: 'x', fields })

describe('DefinitionForm', () => {
  test('続けて 2 回押しても、送るのは 1 回。送り終わるまで、保存のボタンを押せない', async () => {
    const r = setup({ ...emptyForm(), name: 'ハブ' })
    let finish!: () => void
    r.onSubmit.mockImplementation(() => new Promise<void>((res) => (finish = res)))
    const button = screen.getByRole('button', { name: '登録する' })
    // 描き直しを待たずに、続けて 2 回
    fireEvent.click(button)
    fireEvent.click(button)
    expect(r.onSubmit).toHaveBeenCalledTimes(1)
    // 送っている間は aria-disabled（焦点が残る。モーダルの中で、焦点が外へ落ちない）。押しても送らない
    expect(button).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(button)
    expect(r.onSubmit).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(button).not.toHaveAttribute('aria-disabled')
    fireEvent.click(button)
    expect(r.onSubmit).toHaveBeenCalledTimes(2)
  })

  test('型番と製品名を空のまま保存すると、「型番か製品名の、どちらかを入れてください」が製品名の欄の下に出て、送らない。その欄にフォーカス', async () => {
    const r = setup()
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    const name = screen.getByLabelText('製品名')
    expect(name).toHaveAccessibleDescription(`型番か製品名の、どちらかを入れてください ${NAME_HINT}`)
    expect(screen.getByText('型番か製品名の、どちらかを入れてください')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveFocus()
    expect(r.onSubmit).not.toHaveBeenCalled()
  })

  test('製品名は任意。「必須」の印は無く、手がかりの文が付く。型番だけで送れる', async () => {
    const r = setup()
    const name = screen.getByLabelText('製品名')
    expect(screen.queryByText('（必須）')).not.toBeInTheDocument()
    expect(name).not.toHaveAttribute('aria-required')
    expect(name).toHaveAccessibleDescription(NAME_HINT)
    expect(screen.getByText(NAME_HINT)).toBeInTheDocument()
    await r.user.type(screen.getByLabelText('型番'), 'X-1')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(r.onSubmit).toHaveBeenCalledTimes(1)
    expect(r.onSubmit.mock.calls[0][0]).toMatchObject({ model: 'X-1', name: '' })
  })

  test('ポートの名前は任意。空の行には、作られる名前が手がかりとして出て、空のまま送る', async () => {
    const r = setup({ ...emptyForm(), model: 'X-1' })
    await r.user.click(screen.getByRole('button', { name: 'ポートを足す' }))
    await r.user.selectOptions(screen.getByLabelText('ポート 1 の形'), 'HDMI')
    await r.user.selectOptions(screen.getByLabelText('ポート 1 のオスとメス'), 'メス')
    await r.user.selectOptions(screen.getByLabelText('ポート 1 の向き'), '入力')
    expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAttribute('placeholder', 'HDMI 入力')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(r.onSubmit.mock.calls[0][0].ports).toEqual([{ label: '', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' }])
  })

  test('409 KIND_IN_USE なら、読める文をフォームの上に出す', () => {
    setup({ ...emptyForm(), name: 'ハブ' }).rerenderWith({ error: failure(409, 'KIND_IN_USE') })
    expect(screen.getByRole('alert')).toHaveTextContent('この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません')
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
    // 向きは、初めは指定なし。説明の文が付いている
    const direction = screen.getByLabelText('ポート 1 の向き')
    expect(direction).toHaveValue('none')
    expect(direction).toHaveAccessibleDescription(
      '映像や音声のように、流れる向きが決まっている端子で選びます。USB は、ホスト（PC の側）かデバイス（つなぐ機器の側）かが決まっていれば選びます。LAN のように決まらないものは、指定なしのままで構いません',
    )
    expect(within(direction).getAllByRole('option').map((o) => o.textContent)).toEqual(['指定なし', '入力', '出力'])
    await r.user.selectOptions(direction, '出力')
    await r.user.type(screen.getByLabelText('ポート 1 の規格'), 'HDMI 2.1')
    await r.user.click(screen.getByRole('button', { name: 'ポートを足す' }))
    await r.user.type(screen.getByLabelText('ポート 2 の表示名'), '電源')
    await r.user.selectOptions(screen.getByLabelText('ポート 2 の形'), 'DC ジャック')
    await r.user.selectOptions(screen.getByLabelText('ポート 2 のオスとメス'), 'メス')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(r.onSubmit.mock.calls[0][0].ports).toEqual([
      { label: 'HDMI 1', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.1', direction: 'out' },
      { label: '電源', shape: 'dc-barrel', gender: 'female', standard: '', direction: 'none' },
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
    r.rerenderWith({ error: failure(422, 'VALIDATION', { 'ports.1.label': 'ポートの名前は 60 文字以内で入れてください' }) })
    const label = screen.getByLabelText('ポート 2 の表示名')
    expect(label).toHaveAccessibleDescription(`ポートの名前は 60 文字以内で入れてください ${LABEL_HINT}`)
    expect(label).toHaveFocus()
    expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAccessibleDescription(LABEL_HINT)
  })

  describe('サーバの 422 のポートの誤りは、番号ではなく行に付いたまま', () => {
    const message = 'ポートの名前は 60 文字以内で入れてください'
    function setupWithError() {
      const ports = [
        { ...newPort(), label: 'A' },
        { ...newPort(), label: '' },
        { ...newPort(), label: 'C' },
      ]
      const r = setup({ ...emptyForm(), name: 'モニタ', ports })
      r.rerenderWith({ error: failure(422, 'VALIDATION', { 'ports.1.label': message }) })
      expect(screen.getByLabelText('ポート 2 の表示名')).toHaveAccessibleDescription(`${message} ${LABEL_HINT}`)
      return r
    }
    const labelInputs = () => screen.getAllByLabelText(/^ポート \d+ の表示名$/) as HTMLInputElement[]

    test('誤りのある 2 行目を消すと、残った行のどれにも、文と aria-invalid が無い', async () => {
      const r = setupWithError()
      await r.user.click(screen.getByRole('button', { name: 'ポート 2 を消す' }))
      expect(labelInputs().map((e) => e.value)).toEqual(['A', 'C'])
      for (const input of labelInputs()) {
        expect(input).toHaveAccessibleDescription(LABEL_HINT)
        expect(input).not.toHaveAttribute('aria-invalid')
      }
      expect(screen.queryByText(message)).not.toBeInTheDocument()
    })

    test('2 行目を「上へ」動かすと、文は動かした行（いまの 1 行目）の下に出る', async () => {
      const r = setupWithError()
      await r.user.click(screen.getByRole('button', { name: 'ポート 2 を上へ' }))
      expect(labelInputs().map((e) => e.value)).toEqual(['', 'A', 'C'])
      expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAccessibleDescription(`${message} ${LABEL_HINT}`)
      expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByLabelText('ポート 2 の表示名')).toHaveAccessibleDescription(LABEL_HINT)
      expect(screen.getByLabelText('ポート 2 の表示名')).not.toHaveAttribute('aria-invalid')
    })

    test('1 行目を消すと、文は元の 2 行目（いまの 1 行目）の下に出る', async () => {
      const r = setupWithError()
      await r.user.click(screen.getByRole('button', { name: 'ポート 1 を消す' }))
      expect(labelInputs().map((e) => e.value)).toEqual(['', 'C'])
      expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAccessibleDescription(`${message} ${LABEL_HINT}`)
      expect(screen.getByLabelText('ポート 2 の表示名')).toHaveAccessibleDescription(LABEL_HINT)
      expect(screen.getByLabelText('ポート 2 の表示名')).not.toHaveAttribute('aria-invalid')
    })

    test('行そのものの誤り（ports.1）も、行を足したり複製したりしても、元の行に付いたまま', async () => {
      const ports = [{ ...newPort(), label: 'A' }, { ...newPort(), label: 'B' }]
      const r = setup({ ...emptyForm(), name: 'モニタ', ports })
      r.rerenderWith({ error: failure(422, 'VALIDATION', { 'ports.1': 'ポートの形が正しくありません' }) })
      await r.user.click(screen.getByRole('button', { name: 'ポート 1 を複製' }))
      await r.user.click(screen.getByRole('button', { name: 'ポートを足す' }))
      expect(labelInputs().map((e) => e.value)).toEqual(['A', 'A 2', 'B', ''])
      expect(screen.getByLabelText('ポート 3 の表示名')).toHaveAccessibleDescription(`ポートの形が正しくありません ${LABEL_HINT}`)
      expect(screen.getAllByText('ポートの形が正しくありません')).toHaveLength(1)
    })

    test('ポートの数を超える行の誤りは、フォームの上に出す', () => {
      const r = setup({ ...emptyForm(), name: 'モニタ', ports: [{ ...newPort(), label: 'A' }] })
      r.rerenderWith({ error: failure(422, 'VALIDATION', { 'ports.5.label': message }) })
      expect(screen.getByRole('alert')).toHaveTextContent(message)
      expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAccessibleDescription(LABEL_HINT)
    })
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
    expect(alert).toHaveTextContent('読み込み直すと、いまの入力は消えます')
    expect(screen.getByLabelText('製品名')).toHaveValue('直した名前')
    await r.user.click(within(alert).getByRole('button', { name: '読み込み直す' }))
    expect(r.onReload).toHaveBeenCalledTimes(1)
  })

  test('新しく登録するとき（creating）：見える範囲の案内（いまの公開の決まり）が、フォームの上に 1 回と、メモの欄の下にある', () => {
    render(<DefinitionForm initial={emptyForm()} submitLabel="登録する" error={null} onSubmit={vi.fn()} creating />)
    expect(screen.getAllByText(TOP_NOTE)).toHaveLength(1)
    expect(screen.queryByText(/ほかの利用者が検索して見られます|名前やメールアドレス/)).toBeNull()
    expect(screen.getByText(MEMO_NOTE)).toBeInTheDocument()
    expect(screen.getByLabelText('メモ')).toHaveAccessibleDescription(MEMO_NOTE)
    expect(screen.queryByText('メモも、ほかの利用者に見えます')).toBeNull()
  })

  test('定義を変えるとき（creating なし）：フォームの上の案内は出さない。メモの欄の下の文は出す', () => {
    setup()
    expect(screen.queryByText(TOP_NOTE)).toBeNull()
    expect(screen.getByLabelText('メモ')).toHaveAccessibleDescription(MEMO_NOTE)
  })
})

describe('DefinitionForm の書きかけ', () => {
  test('欄を 1 つでも変えたら onDirty(true)。元に戻したら onDirty(false)', async () => {
    const onDirty = vi.fn()
    render(<DefinitionForm initial={emptyForm()} submitLabel="登録する" error={null} onSubmit={vi.fn()} onDirty={onDirty} />)
    const user = userEvent.setup()
    expect(onDirty).toHaveBeenLastCalledWith(false)
    await user.type(screen.getByLabelText('製品名'), 'a')
    expect(onDirty).toHaveBeenLastCalledWith(true)
    await user.clear(screen.getByLabelText('製品名'))
    expect(onDirty).toHaveBeenLastCalledWith(false)
    await user.click(screen.getByRole('radio', { name: 'ケーブル' }))
    expect(onDirty).toHaveBeenLastCalledWith(true)
  })
})
