import { screen } from '@testing-library/react'
import { Link, Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'
import { detailOf, failure, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { EditDefinitionPage, NewDefinitionPage } from './DefinitionFormPage'

function renderAt(route: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/definitions/new" element={<NewDefinitionPage />} />
      <Route path="/definitions/:id" element={<h1>表示のページ</h1>} />
      <Route
        path="/definitions/:id/edit"
        element={
          <>
            <EditDefinitionPage />
            <Link to="/definitions/2/edit">定義 2 を変更</Link>
          </>
        }
      />
    </Routes>,
    { route, me: signedIn },
  )
}

describe('DefinitionFormPage', () => {
  test('登録して保存すると、定義の表示へ移る。一覧の問い合わせは古い扱いになる', async () => {
    const calls = stubApi({ 'POST /api/definitions': () => json({ definition: detailOf({ id: 5, name: 'ハブ' }) }, 201) })
    const r = renderAt('/definitions/new')
    r.client.setQueryData(['definitions', 'mine'], [])
    await r.user.type(screen.getByLabelText('製品名'), 'ハブ')
    await r.user.click(screen.getByRole('button', { name: '登録する' }))
    expect(await screen.findByRole('heading', { name: '表示のページ' })).toBeInTheDocument()
    expect(r.path()).toBe('/definitions/5')
    expect(calls[0].body).toMatchObject({ kind: 'device', name: 'ハブ', ports: [] })
    expect(r.client.getQueryState(['definitions', 'mine'])?.isInvalidated).toBe(true)
    expect(r.client.getQueryData(['definitions', 'detail', 5])).toMatchObject({ id: 5, name: 'ハブ' })
  })

  test('変更では、読んだときの version を送る', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ version: 3 }) }),
      'PUT /api/definitions/1': () => json({ definition: detailOf({ version: 4, name: '新しい名前' }) }),
    })
    const r = renderAt('/definitions/1/edit')
    const name = await screen.findByLabelText('製品名')
    expect(name).toHaveValue('USB ハブ')
    // 読み込んだ向きが選ばれている
    expect(screen.getByLabelText('ポート 1 の向き')).toHaveValue('in')
    expect(screen.getByLabelText('ポート 2 の向き')).toHaveValue('none')
    await r.user.selectOptions(screen.getByLabelText('ポート 2 の向き'), 'ホスト')
    await r.user.clear(name)
    await r.user.type(name, '新しい名前')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('heading', { name: '表示のページ' })).toBeInTheDocument()
    expect(r.path()).toBe('/definitions/1')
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
    const r = renderAt('/definitions/1/edit')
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
      'PUT /api/definitions/1': () =>
        json({ error: { code: 'PORT_IN_USE', message: '結線で使っているポートは消せません（入力）' } }, 409),
    })
    const r = renderAt('/definitions/1/edit')
    await r.user.type(await screen.findByLabelText('製品名'), ' 直した')
    await r.user.click(screen.getByRole('button', { name: 'ポート 1 を消す' }))
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('結線で使っているポートは消せません（入力）')
    expect(alert).toHaveTextContent('結線を外してから、消してください')
    expect(r.path()).toBe('/definitions/1/edit')
    expect(screen.getByLabelText('製品名')).toHaveValue('USB ハブ 直した')
    expect(screen.queryByDisplayValue('入力')).not.toBeInTheDocument()
    expect(screen.getByDisplayValue('出力 1')).toBeInTheDocument()
  })

  test('ほかの人の定義の変更のページは、定義の表示へ移す', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }) })
    const r = renderAt('/definitions/1/edit')
    expect(await screen.findByRole('heading', { name: '表示のページ' })).toBeInTheDocument()
    expect(r.path()).toBe('/definitions/1')
  })

  test('無い定義の変更のページは「見つかりません」', async () => {
    stubApi({ 'GET /api/definitions/1': () => failure(404, 'NOT_FOUND') })
    renderAt('/definitions/1/edit')
    expect(await screen.findByRole('heading', { name: '見つかりません' })).toBeInTheDocument()
  })

  test('同じページのまま別の定義の変更に移ると、その定義の内容と版番号で開き直す', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ id: 1, version: 3, name: '定義 1' }) }),
      'GET /api/definitions/2': () => json({ definition: detailOf({ id: 2, version: 7, name: '定義 2' }) }),
      'PUT /api/definitions/2': () => json({ definition: detailOf({ id: 2, version: 8, name: '定義 2' }) }),
    })
    const r = renderAt('/definitions/1/edit')
    expect(await screen.findByDisplayValue('定義 1')).toBeInTheDocument()
    await r.user.click(screen.getByRole('link', { name: '定義 2 を変更' }))
    expect(await screen.findByDisplayValue('定義 2')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('heading', { name: '表示のページ' })).toBeInTheDocument()
    const put = calls.find((c) => c.key === 'PUT /api/definitions/2')
    expect(put?.body).toMatchObject({ version: 7, name: '定義 2' })
  })
})
