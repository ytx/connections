import { screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { onPlaced, register } from '../app/placeTarget'
import { useModal } from '../app/useModal'
import type { Outcome } from '../places/outcome'
import { BASE } from '../test/defModals'
import { detailOf, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import DefinitionModals from './DefinitionModals'
import { DEF_DRAFT, DRAFT_NOTICE, REASON_TEXT, type DraftState } from './draft'
import { emptyForm, newPort } from './form'
import type { Summary } from './types'

afterEach(() => register(null))

const drafted = (): DraftState => ({
  form: {
    ...emptyForm(),
    kind: 'adapter',
    maker: 'Anker',
    model: 'A8381',
    name: 'USB-C ハブ',
    ports: [{ ...newPort(), label: '入力', shape: 'usb-c', gender: 'female', direction: 'in', standard: '' }],
  },
  notice: DRAFT_NOTICE,
  place: true,
})

// 後ろの頁に、登録のモーダルを、履歴の state つきで開くボタンを置く（「作る」の行と同じ開き方）
function Opener({ state }: { state: DraftState }) {
  const { open } = useModal()
  const location = useLocation()
  const hasDraft = (location.state as Record<string, unknown> | null)?.[DEF_DRAFT] !== undefined
  return (
    <>
      <button type="button" onClick={() => open({ kind: 'def-new' }, undefined, { [DEF_DRAFT]: state })}>
        OPEN
      </button>
      <p data-testid="has-draft">{String(hasDraft)}</p>
    </>
  )
}

async function renderOpened(state: DraftState = drafted()) {
  const r = renderWithProviders(
    <>
      <Opener state={state} />
      <DefinitionModals />
    </>,
    { route: BASE, me: signedIn, root: true },
  )
  await r.user.click(screen.getByRole('button', { name: 'OPEN' }))
  const dialog = await screen.findByRole('dialog', { name: '定義を登録' })
  return { ...r, dialog }
}

const created = detailOf({ id: 5, kind: 'adapter', maker: 'Anker', model: 'A8381', name: 'USB-C ハブ', ports: [] })

describe('登録のモーダルに、下書きを入れて開く（履歴の state の DEF_DRAFT）', () => {
  test('下書きが欄に入り、上に知らせ。読んだ後は、履歴の state から消す（読み込み直すと、空の登録になる）', async () => {
    const r = await renderOpened()
    expect(within(r.dialog).getByLabelText('メーカー')).toHaveValue('Anker')
    expect(within(r.dialog).getByLabelText('型番')).toHaveValue('A8381')
    expect(within(r.dialog).getByLabelText('製品名')).toHaveValue('USB-C ハブ')
    expect(within(r.dialog).getByRole('radio', { name: 'アダプタ' })).toBeChecked()
    expect(within(r.dialog).getByLabelText('ポート 1 の向き')).toHaveValue('in')
    expect(within(r.dialog).getByText(DRAFT_NOTICE)).toBeInTheDocument()
    // 焦点は最初の欄に入るので、上の文は、ダイアログの説明にもつなぐ
    expect(r.dialog).toHaveAccessibleDescription(DRAFT_NOTICE)
    await waitFor(() => expect(screen.getByTestId('has-draft')).toHaveTextContent('false'))
    // 欄の中身は、そのまま
    expect(within(r.dialog).getByLabelText('製品名')).toHaveValue('USB-C ハブ')
    expect(r.path()).toBe(`${BASE}?m=def-new`)
  })

  test('置く先が届け出ていれば「保存して置く」。保存して、置いて、モーダルを閉じ、置いた知らせを出す', async () => {
    const calls = stubApi({ 'POST /api/definitions': () => json({ definition: created }, 201) })
    const place = vi.fn<(d: Summary) => Promise<Outcome>>(() => Promise.resolve({ ok: true }))
    register(place)
    // 知らせを受けた時点で、モーダルが閉じ終わっている（#root の inert が外れている。inert の中の書き替えは、読み上げられない）
    const seen: { inert: boolean; dialog: boolean }[] = []
    const placed = vi.fn(() => {
      seen.push({ inert: document.getElementById('root')!.hasAttribute('inert'), dialog: document.querySelector('[role="dialog"]') !== null })
    })
    const stop = onPlaced(placed)
    const r = await renderOpened()
    expect(document.getElementById('root')).toHaveAttribute('inert')
    await r.user.click(within(r.dialog).getByRole('button', { name: '保存して置く' }))
    await waitFor(() => expect(r.path()).toBe(BASE))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(placed).toHaveBeenCalledTimes(1))
    expect(seen).toEqual([{ inert: false, dialog: false }])
    expect(calls[0].body).toMatchObject({ kind: 'adapter', maker: 'Anker', model: 'A8381', name: 'USB-C ハブ' })
    expect(place).toHaveBeenCalledTimes(1)
    expect(place.mock.calls[0][0]).toMatchObject({ id: 5, kind: 'adapter', port_count: 0 })
    expect(placed).toHaveBeenCalledWith('Anker A8381 USB-C ハブ')
    // 保存した定義は、問い合わせの覚えに入る（後で定義の画面を開いても、取り直さない）
    expect(r.client.getQueryData(['definitions', 'detail', 5])).toMatchObject({ id: 5 })
    stop()
  })

  test('保存は通り、置くのに失敗した：定義は残し、定義の画面へ移って、理由を出す', async () => {
    stubApi({
      'POST /api/definitions': () => json({ definition: created }, 201),
      'GET /api/definitions/5': () => json({ definition: created }),
    })
    register(() => Promise.resolve<Outcome>({ ok: false, fields: {}, top: 'ケーブルは、部屋には置けません', closed: false }))
    const placed = vi.fn()
    const stop = onPlaced(placed)
    const r = await renderOpened()
    await r.user.click(within(r.dialog).getByRole('button', { name: '保存して置く' }))
    const view = await screen.findByRole('dialog', { name: 'Anker A8381 USB-C ハブ' })
    expect(r.path()).toBe(`${BASE}?m=def:5`)
    expect(within(view).getByRole('alert')).toHaveTextContent('定義を保存しました。ケーブルは、部屋には置けません')
    expect(placed).not.toHaveBeenCalled()
    // 理由は、読んだ後に、履歴の state から消す（読み込み直しで、また出ない）
    await waitFor(() => expect(screen.getByTestId('has-draft')).toHaveTextContent('false'))
    stop()
  })

  test('置くのに失敗して、理由の文が無い（ページの側で扱った誤り）：「置けませんでした」', async () => {
    stubApi({
      'POST /api/definitions': () => json({ definition: created }, 201),
      'GET /api/definitions/5': () => json({ definition: created }),
    })
    register(() => Promise.resolve<Outcome>({ ok: false, fields: {}, top: null, closed: true }))
    const r = await renderOpened()
    await r.user.click(within(r.dialog).getByRole('button', { name: '保存して置く' }))
    const view = await screen.findByRole('dialog', { name: 'Anker A8381 USB-C ハブ' })
    expect(within(view).getByRole('alert')).toHaveTextContent('定義を保存しました。置けませんでした')
  })

  test('置く関数が投げた：定義は残し、定義の画面で、誤りの文を出す', async () => {
    stubApi({
      'POST /api/definitions': () => json({ definition: created }, 201),
      'GET /api/definitions/5': () => json({ definition: created }),
    })
    register(() => Promise.reject(new Error('落ちた')))
    const r = await renderOpened()
    await r.user.click(within(r.dialog).getByRole('button', { name: '保存して置く' }))
    const view = await screen.findByRole('dialog', { name: 'Anker A8381 USB-C ハブ' })
    expect(within(view).getByRole('alert')).toHaveTextContent('定義を保存しました。エラーが起きました')
  })

  test('置く先が無いときは、いまの「登録する」。保存すると、定義の画面へ', async () => {
    stubApi({ 'POST /api/definitions': () => json({ definition: created }, 201) })
    const r = await renderOpened()
    expect(within(r.dialog).queryByRole('button', { name: '保存して置く' })).toBeNull()
    await r.user.click(within(r.dialog).getByRole('button', { name: '登録する' }))
    await screen.findByRole('dialog', { name: 'Anker A8381 USB-C ハブ' })
    expect(r.path()).toBe(`${BASE}?m=def:5`)
  })

  test('place が偽なら、置く先があっても「登録する」（置かない）', async () => {
    stubApi({ 'POST /api/definitions': () => json({ definition: created }, 201) })
    const place = vi.fn(() => Promise.resolve<Outcome>({ ok: true }))
    register(place)
    const r = await renderOpened({ ...drafted(), place: false })
    await r.user.click(within(r.dialog).getByRole('button', { name: '登録する' }))
    await screen.findByRole('dialog', { name: 'Anker A8381 USB-C ハブ' })
    expect(place).not.toHaveBeenCalled()
  })

  test('Claude が失敗したときの理由の 1 文も、上に出し、ダイアログの説明につなぐ', async () => {
    const r = await renderOpened({ form: { ...emptyForm(), name: 'Anker A8381' }, notice: REASON_TEXT.failed, place: true })
    expect(within(r.dialog).getByText(REASON_TEXT.failed)).toBeVisible()
    expect(r.dialog).toHaveAccessibleDescription(REASON_TEXT.failed)
  })

  test('知らせが無い（自分で作る）ときは、上に何も出さない。製品名だけ入っている', async () => {
    const r = await renderOpened({ form: { ...emptyForm(), name: 'Anker A8381' }, notice: null, place: true })
    expect(within(r.dialog).getByLabelText('製品名')).toHaveValue('Anker A8381')
    expect(within(r.dialog).queryByText(DRAFT_NOTICE)).toBeNull()
    expect(within(r.dialog).queryByRole('alert')).toBeNull()
    expect(r.dialog).not.toHaveAttribute('aria-describedby')
  })
})
