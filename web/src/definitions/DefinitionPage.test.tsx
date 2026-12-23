import { screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'
import { detailOf, failure, json, signedIn, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import DefinitionPage from './DefinitionPage'

function renderPage(route = '/definitions/1') {
  return renderWithProviders(
    <Routes>
      <Route path="/definitions" element={<h1>一覧のページ</h1>} />
      <Route path="/definitions/:id" element={<DefinitionPage />} />
    </Routes>,
    { route, me: signedIn },
  )
}

describe('DefinitionPage', () => {
  test('内容を出す。自分の定義なら「変更する」と「削除する」', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '変更する' })).toHaveAttribute('href', '/definitions/1/edit')
    expect(screen.getByRole('button', { name: '削除する' })).toBeInTheDocument()
    const buy = screen.getByRole('link', { name: 'https://connections.example.com/buy' })
    expect(buy).toHaveAttribute('href', 'https://connections.example.com/buy')
    expect(buy).toHaveAttribute('target', '_blank')
    expect(buy).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    expect(screen.getByText('12.5 cm')).toBeInTheDocument()
    expect(screen.getByText('4 cm')).toBeInTheDocument()
    expect(screen.getByText('2026/01/01')).toBeInTheDocument()
    // ポートの表
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toHaveTextContent('入力')
    expect(rows[1]).toHaveTextContent('USB-C')
    expect(rows[1]).toHaveTextContent('メス')
    expect(rows[1]).toHaveTextContent('USB 3.2 Gen 2')
  })

  test('ほかの人の定義なら、「変更する」も「削除する」も出ない', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }) })
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'メーカー X-1 USB ハブ' })
    expect(screen.queryByRole('link', { name: '変更する' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '削除する' })).not.toBeInTheDocument()
  })

  test('http(s) で始まらないリンクは、リンクにせず文字で出す。メモのタグも文字で出す', async () => {
    stubApi({
      'GET /api/definitions/1': () =>
        json({ definition: detailOf({ purchase_url: 'javascript:alert(1)', memo: '<b>x</b>\n2 行目' }) }),
    })
    const r = renderPage()
    expect(await screen.findByText('javascript:alert(1)')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'javascript:alert(1)' })).not.toBeInTheDocument()
    expect(r.container.querySelector('a[href^="javascript"]')).toBeNull()
    const memo = screen.getByText((_, el) => el?.textContent === '<b>x</b>\n2 行目' && el.tagName === 'DD')
    expect(memo.querySelector('b')).toBeNull()
  })

  test('削除すると確認の文。もう 1 回押すと消して、一覧へ移る', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'DELETE /api/definitions/1': () => json({ ok: true }),
    })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '削除する' }))
    expect(screen.getByText('この定義を消します。元に戻せません')).toBeInTheDocument()
    expect(calls.map((c) => c.key)).not.toContain('DELETE /api/definitions/1')
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    expect(await screen.findByRole('heading', { name: '一覧のページ' })).toBeInTheDocument()
    expect(r.path()).toBe('/definitions')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/definitions/1', 'DELETE /api/definitions/1'])
    expect(r.client.getQueryData(['definitions', 'detail', 1])).toBeUndefined()
  })

  test('削除に失敗したら、文を出して、ページに残る', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'DELETE /api/definitions/1': () => failure(403, 'FORBIDDEN'),
    })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '削除する' }))
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    expect(await screen.findByText('この操作は、できません')).toBeInTheDocument()
    expect(r.path()).toBe('/definitions/1')
  })

  test('404 なら「見つかりません」と、一覧へのリンク', async () => {
    stubApi({ 'GET /api/definitions/1': () => failure(404, 'NOT_FOUND') })
    renderPage()
    expect(await screen.findByRole('heading', { name: '見つかりません' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '定義の一覧へ' })).toHaveAttribute('href', '/definitions')
  })

  test('数でない id は、問い合わせずに「見つかりません」', async () => {
    const calls = stubApi({})
    renderPage('/definitions/abc')
    expect(await screen.findByRole('heading', { name: '見つかりません' })).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })
})
