import { screen, within } from '@testing-library/react'
import { Route, Routes, useNavigate } from 'react-router'
import { describe, expect, test } from 'vitest'
import { json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import CatalogPage from './CatalogPage'

// ブラウザの「戻る」の代わり
function Back() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(-1)}>
      ブラウザで戻る
    </button>
  )
}

function renderAt(route: string) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/catalog"
        element={
          <>
            <CatalogPage />
            <Back />
          </>
        }
      />
    </Routes>,
    { route, me: signedIn },
  )
}

const page = (definitions: ReturnType<typeof summaryOf>[], n = 1, has_more = false) =>
  json({ definitions, page: n, has_more })

describe('CatalogPage', () => {
  test('開いた直後は、語なしの 1 ページ目を出す。種類、名前、ポートの数、直した日、取り込まれた回数', async () => {
    const calls = stubApi({
      'GET /api/catalog?page=1': () =>
        page([summaryOf({ id: 4, mine: false, kind: 'cable', name: 'HDMI ケーブル', port_count: 2, import_count: 7 })]),
    })
    renderAt('/catalog')
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(within(items[0]).getByRole('link', { name: 'メーカー X-1 HDMI ケーブル' })).toHaveAttribute('href', '/definitions/4')
    expect(items[0]).toHaveTextContent('ケーブル')
    expect(items[0]).toHaveTextContent('ポート 2')
    expect(items[0]).toHaveTextContent('2026/01/01')
    expect(items[0]).toHaveTextContent('取り込み 7 回')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/catalog?page=1'])
    expect(screen.getByRole('searchbox', { name: '探す言葉' })).toHaveValue('')
  })

  test('汎用の定義には「汎用」の印を出す。ほかの定義には出さない', async () => {
    stubApi({
      'GET /api/catalog?page=1': () =>
        page([
          summaryOf({ id: 4, mine: false, generic: true, maker: '', model: '', kind: 'cable', name: 'HDMI ケーブル' }),
          summaryOf({ id: 5, mine: false, name: 'ほかの人の' }),
          summaryOf({ id: 6, mine: true, name: '自分の' }),
        ]),
    })
    renderAt('/catalog')
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]).getByRole('link', { name: 'HDMI ケーブル' })).toHaveAttribute('href', '/definitions/4')
    expect(within(items[0]).getByText('汎用', { exact: true })).toHaveClass('badge')
    expect(within(items[1]).queryByText('汎用', { exact: true })).toBeNull()
    expect(within(items[2]).queryByText('汎用', { exact: true })).toBeNull()
    expect(within(items[2]).getByText('自分の定義', { exact: true })).toBeInTheDocument()
  })

  test('URL の語、種類、ページで問い合わせ、入力にも入れる', async () => {
    const calls = stubApi({ 'GET /api/catalog?q=dock&kind=device&page=2': () => page([summaryOf({ mine: false })], 2) })
    renderAt('/catalog?q=dock&kind=device&page=2')
    await screen.findAllByRole('listitem')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/catalog?q=dock&kind=device&page=2'])
    expect(screen.getByRole('searchbox', { name: '探す言葉' })).toHaveValue('dock')
    expect(screen.getByRole('combobox', { name: '種類' })).toHaveValue('device')
  })

  test('語を入れて「探す」と、URL の q が変わり、page は 1 に戻る', async () => {
    stubApi({
      'GET /api/catalog?q=dock&kind=device&page=2': () => page([summaryOf({ mine: false })], 2),
      'GET /api/catalog?q=hdmi+%E3%83%8F%E3%83%96&kind=device&page=1': () => page([summaryOf({ id: 8, mine: false })]),
    })
    const r = renderAt('/catalog?q=dock&kind=device&page=2')
    const box = await screen.findByRole('searchbox', { name: '探す言葉' })
    await screen.findAllByRole('listitem')
    await r.user.clear(box)
    await r.user.type(box, 'hdmi ハブ')
    await r.user.click(screen.getByRole('button', { name: '探す' }))
    expect(await screen.findByRole('link', { name: 'メーカー X-1 USB ハブ' })).toHaveAttribute('href', '/definitions/8')
    expect(r.path()).toBe('/catalog?q=hdmi+%E3%83%8F%E3%83%96&kind=device&page=1')
  })

  test('「次へ」で page が 1 増える。has_more が false なら「次へ」は押せない。1 ページ目では「前へ」も押せない', async () => {
    stubApi({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 1, mine: false })], 1, true),
      'GET /api/catalog?page=2': () => page([summaryOf({ id: 2, mine: false, name: '2 ページ目' })], 2, false),
    })
    const r = renderAt('/catalog')
    await screen.findAllByRole('listitem')
    expect(screen.getByRole('button', { name: '前へ' })).toBeDisabled()
    await r.user.click(screen.getByRole('button', { name: '次へ' }))
    expect(await screen.findByRole('link', { name: 'メーカー X-1 2 ページ目' })).toBeInTheDocument()
    expect(r.path()).toBe('/catalog?page=2')
    expect(screen.getByRole('button', { name: '次へ' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '前へ' })).toBeEnabled()
  })

  test('0 件なら「見つかりません。自分で登録できます」と、登録へのリンク', async () => {
    stubApi({ 'GET /api/catalog?q=zzz&page=1': () => page([]) })
    renderAt('/catalog?q=zzz')
    expect(await screen.findByText('見つかりません。自分で登録できます')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '新しく登録する' })).toHaveAttribute('href', '/definitions/new')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  test('自分の定義には「自分の定義」、写しを持っている定義には「取り込み済み」の印', async () => {
    stubApi({
      'GET /api/catalog?page=1': () =>
        page([
          summaryOf({ id: 1, mine: true, name: '自分の' }),
          summaryOf({ id: 2, mine: false, name: '取り込んだ', my_copy_ids: [5] }),
          summaryOf({ id: 3, mine: false, name: 'ほかの' }),
        ]),
    })
    renderAt('/catalog')
    const items = await screen.findAllByRole('listitem')
    expect(within(items[0]).getByText('自分の定義')).toBeInTheDocument()
    expect(within(items[0]).queryByText('取り込み済み')).not.toBeInTheDocument()
    expect(within(items[1]).getByText('取り込み済み')).toBeInTheDocument()
    expect(within(items[1]).queryByText('自分の定義')).not.toBeInTheDocument()
    expect(within(items[2]).queryByText('取り込み済み')).not.toBeInTheDocument()
    expect(within(items[2]).queryByText('自分の定義')).not.toBeInTheDocument()
  })

  test('URL のページや種類が正しくなければ、1 ページ目と「すべて」で問い合わせる', async () => {
    const calls = stubApi({ 'GET /api/catalog?page=1': () => page([]) })
    renderAt('/catalog?kind=xyz&page=abc')
    await screen.findByText('見つかりません。自分で登録できます')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/catalog?page=1'])
    expect(screen.getByRole('combobox', { name: '種類' })).toHaveValue('')
  })

  test('「探す」の後に戻ると、前の語、種類、結果に戻る', async () => {
    stubApi({
      'GET /api/catalog?q=dock&kind=cable&page=1': () => page([summaryOf({ id: 1, mine: false, name: '前の結果' })]),
      'GET /api/catalog?q=hub&kind=cable&page=1': () => page([summaryOf({ id: 2, mine: false, name: '後の結果' })]),
    })
    const r = renderAt('/catalog?q=dock&kind=cable')
    const box = await screen.findByRole('searchbox', { name: '探す言葉' })
    await screen.findByRole('link', { name: 'メーカー X-1 前の結果' })
    await r.user.clear(box)
    await r.user.type(box, 'hub')
    await r.user.click(screen.getByRole('button', { name: '探す' }))
    await screen.findByRole('link', { name: 'メーカー X-1 後の結果' })
    await r.user.click(screen.getByRole('button', { name: 'ブラウザで戻る' }))
    expect(await screen.findByRole('link', { name: 'メーカー X-1 前の結果' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: '探す言葉' })).toHaveValue('dock')
    expect(screen.getByRole('combobox', { name: '種類' })).toHaveValue('cable')
  })
})
