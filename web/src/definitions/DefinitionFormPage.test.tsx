import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { detailOf, failure, json, signedIn, stubApi } from '../test/definitions'
import { Link } from 'react-router'
import { BASE, renderDefModal } from '../test/defModals'
import { renderWithProviders } from '../test/render'
import { unloadPrevented } from '../test/unload'
import { placeKeys } from '../places/keys'
import DefinitionModals from './DefinitionModals'

// 定義の登録と変更のモーダル（?m=def-new、?m=def-edit:{id}）。区切り 8 までのページ（/definitions/new、/edit）の確かめを移した
describe('定義の登録・変更のモーダル', () => {
  test('登録して保存すると、内容のモーダルへ移る（?m= を置き換える）。一覧と図の問い合わせは古い扱いになる', async () => {
    const calls = stubApi({
      'POST /api/definitions': () => json({ definition: detailOf({ id: 5, name: 'ハブ' }) }, 201),
    })
    const r = renderDefModal('?m=def-new')
    r.client.setQueryData(['definitions', 'mine'], [])
    r.client.setQueryData(placeKeys.graph(1), { place: { id: 1 } })
    await r.user.type(await screen.findByLabelText('製品名'), 'ハブ')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 ハブ' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:5`)
    expect(calls[0].body).toMatchObject({ kind: 'device', name: 'ハブ', ports: [] })
    expect(r.client.getQueryState(['definitions', 'mine'])?.isInvalidated).toBe(true)
    // 後ろの図（箱の題名、ポートの名前）も取り直す
    expect(r.client.getQueryState(placeKeys.graph(1))?.isInvalidated).toBe(true)
    expect(r.client.getQueryData(['definitions', 'detail', 5])).toMatchObject({ id: 5, name: 'ハブ' })
  })

  test('登録のモーダルを開くと、最初の欄（種類）へ焦点', async () => {
    stubApi({})
    renderDefModal('?m=def-new')
    const dialog = await screen.findByRole('dialog', { name: '定義を登録' })
    expect(within(dialog).getByRole('radio', { name: '機器' })).toHaveFocus()
  })

  test('変更のモーダルも、読み込んだ後に、最初の欄（種類）へ焦点（登録のモーダルと同じ）', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    renderDefModal('?m=def-edit:1')
    await screen.findByLabelText('製品名')
    const dialog = screen.getByRole('dialog', { name: '定義を変更' })
    await waitFor(() => expect(within(dialog).getByRole('radio', { name: '機器' })).toHaveFocus())
  })

  test('見える範囲の案内（あなただけが使えます…）は、登録のモーダルだけ。変更のモーダルでは出さない', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderDefModal('?m=def-new')
    const created = await screen.findByRole('dialog', { name: '定義を登録' })
    expect(within(created).getByText(/^登録した定義は、あなただけが使えます/)).toBeInTheDocument()
    r.unmount()
    renderDefModal('?m=def-edit:1')
    await screen.findByLabelText('製品名')
    const edit = screen.getByRole('dialog', { name: '定義を変更' })
    expect(within(edit).queryByText(/あなただけが使えます/)).toBeNull()
    expect(within(edit).getByText('公開すると、メモも、ほかの人に見えます')).toBeInTheDocument()
  })

  test('変更では、読んだときの version を送る。保存すると内容のモーダルへ', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ version: 3 }) }),
      'PUT /api/definitions/1': () => json({ definition: detailOf({ version: 4, name: '新しい名前' }) }),
    })
    const r = renderDefModal('?m=def-edit:1')
    const name = await screen.findByLabelText('製品名')
    expect(name).toHaveValue('USB ハブ')
    // 読み込んだ向きが選ばれている
    expect(screen.getByLabelText('ポート 1 の向き')).toHaveValue('in')
    expect(screen.getByLabelText('ポート 2 の向き')).toHaveValue('none')
    await r.user.selectOptions(screen.getByLabelText('ポート 2 の向き'), 'ホスト')
    await r.user.clear(name)
    await r.user.type(name, '新しい名前')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 新しい名前' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
    const put = calls.find((c) => c.key === 'PUT /api/definitions/1')
    expect(put?.body).toMatchObject({
      version: 3,
      name: '新しい名前',
      ports: [
        { port_key: '0123456789abcdef', label: '入力', direction: 'in' },
        { port_key: 'fedcba9876543210', label: '出力 1', direction: 'out' },
      ],
    })
  })

  test('409 のあと「読み込み直す」を押すと、新しい内容と版番号で開き直す', async () => {
    let version = 3
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ version, name: `版 ${version}` }) }),
      'PUT /api/definitions/1': () => failure(409, 'VERSION_CONFLICT'),
    })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.type(await screen.findByLabelText('製品名'), ' 直した')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByText('ほかの画面で、この定義が変更されています。読み込み直してください')).toBeInTheDocument()
    expect(screen.getByLabelText('製品名')).toHaveValue('版 3 直した')

    version = 5
    await r.user.click(screen.getByRole('button', { name: '読み込み直す' }))
    expect(await screen.findByDisplayValue('版 5')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('alert')
    expect(calls.filter((c) => c.key === 'PUT /api/definitions/1').map((c) => (c.body as { version: number }).version)).toEqual([3, 5])
  })

  test('409 PORT_IN_USE なら、サーバの文（ポートの名前入り）と「結線を外してから、消してください」。入力は残す', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'PUT /api/definitions/1': () => json({ error: { code: 'PORT_IN_USE', message: '結線で使っているポートは消せません（入力）' } }, 409),
    })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.type(await screen.findByLabelText('製品名'), ' 直した')
    await r.user.click(screen.getByRole('button', { name: 'ポート 1 を消す' }))
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('結線で使っているポートは消せません（入力）')
    expect(alert).toHaveTextContent('結線を外してから、消してください')
    expect(r.path()).toBe(`${BASE}?m=def-edit:1`)
    expect(screen.getByLabelText('製品名')).toHaveValue('USB ハブ 直した')
    expect(screen.queryByDisplayValue('入力')).not.toBeInTheDocument()
    expect(screen.getByDisplayValue('出力 1')).toBeInTheDocument()
  })

  test('409 KIND_IN_USE なら、読める文。入力は残し、モーダルに残る', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'PUT /api/definitions/1': () => failure(409, 'KIND_IN_USE'),
    })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.click(await screen.findByRole('radio', { name: 'ケーブル' }))
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません')
    expect(screen.getByRole('radio', { name: 'ケーブル' })).toBeChecked()
    expect(r.path()).toBe(`${BASE}?m=def-edit:1`)
  })

  test('422 の欄の誤りは、その欄の下。焦点はその欄へ（モーダルの中）', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'PUT /api/definitions/1': () => failure(422, 'VALIDATION', { maker: 'メーカーは 100 文字までです' }),
    })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.type(await screen.findByLabelText('メーカー'), 'x')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    const maker = screen.getByLabelText('メーカー')
    await waitFor(() => expect(maker).toHaveAttribute('aria-invalid', 'true'))
    expect(maker).toHaveAccessibleDescription('メーカーは 100 文字までです')
    expect(maker).toHaveFocus()
  })

  test('ほかの人の定義の変更は、内容のモーダルへ置き換える', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }) })
    const r = renderDefModal('?m=def-edit:1')
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
    expect(screen.queryByRole('button', { name: '保存する' })).not.toBeInTheDocument()
  })

  test('無い定義の変更は「定義が見つかりません」', async () => {
    stubApi({ 'GET /api/definitions/1': () => failure(404, 'NOT_FOUND') })
    renderDefModal('?m=def-edit:1')
    expect(await screen.findByRole('dialog', { name: '定義が見つかりません' })).toBeInTheDocument()
  })

  test('書きかけがあるまま閉じようとすると、確かめる。「書き続ける」なら残る。「書きかけを捨てて閉じる」で閉じる', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.type(await screen.findByLabelText('製品名'), ' 直した')
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '書き続ける' }))
    expect(screen.getByLabelText('製品名')).toHaveValue('USB ハブ 直した')
    await r.user.click(screen.getByRole('button', { name: '閉じる' }))
    await r.user.click(screen.getByRole('button', { name: '書きかけを捨てて閉じる' }))
    expect(r.path()).toBe(BASE)
  })

  test('書きかけがある間は、読み込み直し・タブを閉じるときに、ブラウザの確かめを求める（登録・変更）', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const e = renderDefModal('?m=def-edit:1')
    const name = await screen.findByLabelText('製品名')
    expect(unloadPrevented()).toBe(false)
    await e.user.type(name, ' 直した')
    expect(unloadPrevented()).toBe(true)
    e.unmount()
    expect(unloadPrevented()).toBe(false)
    const n = renderDefModal('?m=def-new')
    await n.user.type(await screen.findByLabelText('製品名'), 'ハブ')
    expect(unloadPrevented()).toBe(true)
  })

  test('開いただけ（何も変えていない）なら、確かめずに閉じる', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderDefModal('?m=def-edit:1')
    await screen.findByLabelText('製品名')
    await r.user.keyboard('{Escape}')
    expect(r.path()).toBe(BASE)
  })

  test('「やめる」は、内容のモーダルへ（書きかけがあれば確かめる）。登録の「やめる」は閉じる', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.type(await screen.findByLabelText('製品名'), ' 直した')
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(screen.getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '書きかけを捨てて閉じる' }))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
    r.unmount()
    const n = renderDefModal('?m=def-new')
    await n.user.click(await screen.findByRole('button', { name: 'やめる' }))
    expect(n.path()).toBe(BASE)
  })

  test('保存の送信中は、閉じない（閉じるボタンは aria-disabled、Esc も効かない）', async () => {
    let finish!: (r: Response) => void
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'PUT /api/definitions/1': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = renderDefModal('?m=def-edit:1')
    await r.user.type(await screen.findByLabelText('製品名'), 'x')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '閉じる' })).toHaveAttribute('aria-disabled', 'true'))
    await r.user.keyboard('{Escape}')
    expect(r.path()).toBe(`${BASE}?m=def-edit:1`)
    finish(json({ definition: detailOf({ version: 4 }) }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:1`))
  })

  test('別の定義の変更に移る（?m= が変わる）と、その定義の内容と版番号で開き直す', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ id: 1, version: 3, name: '定義 1' }) }),
      'GET /api/definitions/2': () => json({ definition: detailOf({ id: 2, version: 7, name: '定義 2' }) }),
      'PUT /api/definitions/2': () => json({ definition: detailOf({ id: 2, version: 8, name: '定義 2' }) }),
    })
    const r = renderWithProviders(
      <>
        <DefinitionModals />
        <Link to={`${BASE}?m=def-edit:2`} replace>
          定義 2 を変更
        </Link>
      </>,
      { route: `${BASE}?m=def-edit:1`, me: signedIn, root: true },
    )
    expect(await screen.findByDisplayValue('定義 1')).toBeInTheDocument()
    await r.user.click(screen.getByRole('link', { name: '定義 2 を変更' }))
    expect(await screen.findByDisplayValue('定義 2')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:2`))
    const put = calls.find((c) => c.key === 'PUT /api/definitions/2')
    expect(put?.body).toMatchObject({ version: 7, name: '定義 2' })
  })
})
