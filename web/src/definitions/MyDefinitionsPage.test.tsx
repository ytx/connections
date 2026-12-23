import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import MyDefinitionsPage from './MyDefinitionsPage'

describe('MyDefinitionsPage', () => {
  test('2 個なら 2 行。種類、名前、ポートの数、直した日。取り込み元に更新があるものに「更新があります」', async () => {
    stubApi({
      'GET /api/definitions': () =>
        json({
          definitions: [
            summaryOf({ id: 1, name: 'USB ハブ', port_count: 4 }),
            summaryOf({
              id: 2,
              kind: 'cable',
              maker: '',
              model: '',
              name: 'HDMI ケーブル',
              port_count: 2,
              updated_at: '2026-03-04T12:00:00Z',
              source: { id: 9, version: 1, latest_version: 2, has_update: true },
            }),
          ],
        }),
    })
    renderWithProviders(<MyDefinitionsPage />, { route: '/definitions', me: signedIn })
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByRole('link', { name: 'メーカー X-1 USB ハブ' })).toHaveAttribute('href', '/definitions/1')
    expect(items[0]).toHaveTextContent('機器')
    expect(items[0]).toHaveTextContent('ポート 4')
    expect(items[0]).toHaveTextContent('2026/01/01')
    expect(within(items[0]).queryByText('更新があります')).not.toBeInTheDocument()
    expect(within(items[1]).getByRole('link', { name: 'HDMI ケーブル' })).toHaveAttribute('href', '/definitions/2')
    expect(items[1]).toHaveTextContent('ケーブル')
    expect(items[1]).toHaveTextContent('2026/03/04')
    // 印は、取り込み元との差分の画面へのリンク
    expect(within(items[1]).getByRole('link', { name: '更新があります' })).toHaveAttribute(
      'href',
      '/definitions/2/merge?other=9',
    )
    expect(screen.getByRole('link', { name: '新しく登録する' })).toHaveAttribute('href', '/definitions/new')
  })

  test('0 個なら「まだ、定義がありません」と、登録と「探す」へのリンク', async () => {
    stubApi({ 'GET /api/definitions': () => json({ definitions: [] }) })
    renderWithProviders(<MyDefinitionsPage />, { route: '/definitions', me: signedIn })
    expect(await screen.findByText('まだ、定義がありません')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '新しく登録する' })).toHaveAttribute('href', '/definitions/new')
    expect(screen.getByRole('link', { name: '探す' })).toHaveAttribute('href', '/catalog')
  })

  test('取得に失敗したら、文と「やり直す」。押すと取り直す', async () => {
    let fail = true
    stubApi({
      'GET /api/definitions': () => {
        if (fail) throw new TypeError('network')
        return json({ definitions: [summaryOf()] })
      },
    })
    const r = renderWithProviders(<MyDefinitionsPage />, { route: '/definitions', me: signedIn })
    expect(await screen.findByText('サーバにつながりません')).toBeInTheDocument()
    fail = false
    await r.user.click(screen.getByRole('button', { name: 'やり直す' }))
    expect(await screen.findAllByRole('listitem')).toHaveLength(1)
  })

  test('応答の形が違えば「エラーが起きました」', async () => {
    stubApi({ 'GET /api/definitions': () => json({ definitions: [{ id: 'x' }] }) })
    renderWithProviders(<MyDefinitionsPage />, { route: '/definitions', me: signedIn })
    expect(await screen.findByText('エラーが起きました')).toBeInTheDocument()
  })
})
