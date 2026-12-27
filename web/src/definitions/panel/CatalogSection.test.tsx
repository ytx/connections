import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { detailOf, failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { expectUniqueNames } from '../../test/names'
import { renderWithProviders } from '../../test/render'
import DefinitionPanels from './DefinitionPanels'

const ROUTE = '/places/1/diagrams/1'

const page = (definitions: ReturnType<typeof summaryOf>[], n = 1, has_more = false) => json({ definitions, page: n, has_more })

// 「足す」の定義の 2 つの節を描き、「探して取り込む」を開く
async function renderCatalog(handlers: Parameters<typeof stubApi>[0]) {
  const calls = stubApi({ 'GET /api/definitions': () => json({ definitions: [] }), ...handlers })
  const r = renderWithProviders(<DefinitionPanels busy={false} onPlace={() => Promise.resolve({ ok: true })} />, { route: ROUTE, me: signedIn })
  await r.user.click(screen.getByRole('button', { name: '探して取り込む', expanded: false }))
  return { ...r, calls }
}

const section = () => screen.getByRole('region', { name: '探して取り込む' })
const results = () => within(within(section()).getByRole('list', { name: '検索の結果' })).getAllByRole('listitem')

// 区切り 8 までの探すページ（/catalog）の確かめを、パネルの節へ移した
describe('「探して取り込む」', () => {
  test('開いた直後は、語なしの 1 ページ目を出す。種類のアイコン、名前（押すと内容のモーダル）、ポートの数、直した日、取り込まれた回数、取り込むボタン', async () => {
    const { calls } = await renderCatalog({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 4, mine: false, kind: 'cable', name: 'HDMI ケーブル', port_count: 2, import_count: 7 })]),
    })
    const items = await within(section()).findAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(within(items[0]).getByRole('link', { name: 'メーカー X-1 HDMI ケーブル' })).toHaveAttribute('href', `${ROUTE}?m=def:4`)
    expect(within(items[0]).getByRole('img', { name: 'ケーブル' })).toBeInTheDocument()
    expect(items[0]).toHaveTextContent('ポート 2')
    expect(items[0]).toHaveTextContent('2026/01/01')
    expect(items[0]).toHaveTextContent('取り込み 7 回')
    expect(within(items[0]).getByRole('button', { name: 'メーカー X-1 HDMI ケーブルを取り込む' })).toBeInTheDocument()
    // 取り込む・題名のリンクには、行のメタを説明に結び付ける（同じ題名の行を見分けるため）
    expect(within(items[0]).getByRole('button', { name: 'メーカー X-1 HDMI ケーブルを取り込む' })).toHaveAccessibleDescription('ポート 2・2026/01/01・取り込み 7 回')
    expect(within(items[0]).getByRole('link', { name: 'メーカー X-1 HDMI ケーブル' })).toHaveAccessibleDescription('ポート 2・2026/01/01・取り込み 7 回')
    expect(calls.map((c) => c.key)).toContain('GET /api/catalog?page=1')
    expect(within(section()).getByRole('searchbox', { name: '探す言葉' })).toHaveValue('')
  })

  test('検索の結果の一覧に、同じ名前のボタン・リンクが 2 つ無い（取り込むは「（題名）を取り込む」）', async () => {
    await renderCatalog({
      'GET /api/catalog?page=1': () =>
        page([summaryOf({ id: 4, mine: false, name: 'HDMI ケーブル' }), summaryOf({ id: 5, mine: false, name: 'LAN ケーブル' })]),
    })
    await within(section()).findAllByRole('listitem')
    expectUniqueNames(within(section()).getByRole('list', { name: '検索の結果' }))
  })

  test('汎用の定義が先頭（サーバの並びのまま）。汎用には「汎用」の印、ほかには出さない。自分の定義には「自分の定義」で、取り込むボタンは無い', async () => {
    await renderCatalog({
      'GET /api/catalog?page=1': () =>
        page([
          summaryOf({ id: 4, mine: false, generic: true, maker: '', model: '', kind: 'cable', name: 'HDMI ケーブル' }),
          summaryOf({ id: 5, mine: false, name: 'ほかの人の' }),
          summaryOf({ id: 6, mine: true, name: '自分の' }),
        ]),
    })
    const items = await within(section()).findAllByRole('listitem')
    expect(items.map((li) => within(li).getByRole('link').textContent)).toEqual(['HDMI ケーブル', 'メーカー X-1 ほかの人の', 'メーカー X-1 自分の'])
    expect(within(items[0]).getByText('汎用', { exact: true })).toHaveClass('badge')
    expect(within(items[1]).queryByText('汎用', { exact: true })).toBeNull()
    expect(within(items[2]).queryByText('汎用', { exact: true })).toBeNull()
    expect(within(items[2]).getByText('自分の定義', { exact: true })).toBeInTheDocument()
    expect(within(items[2]).queryByRole('button', { name: /を取り込む$/ })).not.toBeInTheDocument()
  })

  test('写しを持っている定義には「取り込み済み」の印（取り込むボタンは無い）', async () => {
    await renderCatalog({
      'GET /api/catalog?page=1': () =>
        page([
          summaryOf({ id: 1, mine: true, name: '自分の' }),
          summaryOf({ id: 2, mine: false, name: '取り込んだ', my_copy_ids: [5] }),
          summaryOf({ id: 3, mine: false, name: 'ほかの' }),
        ]),
    })
    const items = await within(section()).findAllByRole('listitem')
    expect(within(items[0]).queryByText('取り込み済み')).not.toBeInTheDocument()
    expect(within(items[1]).getByText('取り込み済み')).toBeInTheDocument()
    expect(within(items[1]).queryByText('自分の定義')).not.toBeInTheDocument()
    expect(within(items[1]).queryByRole('button', { name: /を取り込む$/ })).not.toBeInTheDocument()
    expect(within(items[2]).queryByText('取り込み済み')).not.toBeInTheDocument()
    expect(within(items[2]).getByRole('button', { name: 'メーカー X-1 ほかのを取り込む' })).toBeInTheDocument()
  })

  test('語と種類を入れて「探す」と、その条件で 1 ページ目を問い合わせる', async () => {
    const r = await renderCatalog({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 1, mine: false })]),
      'GET /api/catalog?q=hdmi+%E3%83%8F%E3%83%96&kind=cable&page=1': () => page([summaryOf({ id: 8, mine: false, name: '見つけた' })]),
    })
    await within(section()).findAllByRole('listitem')
    await r.user.type(within(section()).getByRole('searchbox', { name: '探す言葉' }), '  hdmi ハブ ')
    await r.user.selectOptions(within(section()).getByRole('combobox', { name: '種類' }), 'cable')
    await r.user.click(within(section()).getByRole('button', { name: '探す' }))
    expect(await within(section()).findByRole('link', { name: 'メーカー X-1 見つけた' })).toHaveAttribute('href', `${ROUTE}?m=def:8`)
  })

  test('「次へ」で 2 ページ目。has_more が false なら「次へ」は押せない。1 ページ目では「前へ」も押せない', async () => {
    const r = await renderCatalog({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 1, mine: false })], 1, true),
      'GET /api/catalog?page=2': () => page([summaryOf({ id: 2, mine: false, name: '2 ページ目' })], 2, false),
    })
    await within(section()).findAllByRole('listitem')
    expect(within(section()).getByRole('button', { name: '前へ' })).toBeDisabled()
    await r.user.click(within(section()).getByRole('button', { name: '次へ' }))
    expect(await within(section()).findByRole('link', { name: 'メーカー X-1 2 ページ目' })).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: '次へ' })).toBeDisabled()
    expect(within(section()).getByRole('button', { name: '前へ' })).toBeEnabled()
    // パネルの中の条件なので、ページの URL は変えない
    expect(r.path()).toBe(ROUTE)
  })

  test('0 件なら「見つかりません。自分で登録できます」と「新しく登録する」（登録のモーダル）', async () => {
    const r = await renderCatalog({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 1, mine: false })]),
      'GET /api/catalog?q=zzz&page=1': () => page([]),
    })
    await within(section()).findAllByRole('listitem')
    await r.user.type(within(section()).getByRole('searchbox', { name: '探す言葉' }), 'zzz')
    await r.user.click(within(section()).getByRole('button', { name: '探す' }))
    expect(await within(section()).findByText('見つかりません。自分で登録できます')).toBeInTheDocument()
    expect(within(section()).queryByRole('list')).not.toBeInTheDocument()
    await r.user.click(within(section()).getByRole('button', { name: '新しく登録する' }))
    expect(r.path()).toBe(`${ROUTE}?m=def-new`)
  })

  test('読み込みに失敗したら、文と「やり直す」。押すと取り直す', async () => {
    let fail = true
    const r = await renderCatalog({
      'GET /api/catalog?page=1': () => {
        if (fail) throw new TypeError('network')
        return page([summaryOf({ id: 1, mine: false })])
      },
    })
    expect(await within(section()).findByText('サーバにつながりません')).toBeInTheDocument()
    fail = false
    await r.user.click(within(section()).getByRole('button', { name: 'やり直す' }))
    expect(await within(section()).findAllByRole('listitem')).toHaveLength(1)
  })

  test('取り込むと、写しを作り、「定義から置く」の一覧に現れ、行の印が「取り込み済み」に変わる', async () => {
    let copied = false
    const copy = summaryOf({ id: 20, name: 'ほかの', source: { id: 3, version: 1, latest_version: 1, has_update: false, generic: false } })
    const calls = stubApi({
      'GET /api/definitions': () => json({ definitions: copied ? [copy] : [] }),
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 3, mine: false, name: 'ほかの', my_copy_ids: copied ? [20] : [] })]),
      'POST /api/definitions/3/copy': () => {
        copied = true
        return json({ definition: detailOf({ id: 20, name: 'ほかの' }) }, 201)
      },
    })
    const r = renderWithProviders(<DefinitionPanels busy={false} onPlace={() => Promise.resolve({ ok: true })} />, { route: ROUTE, me: signedIn })
    expect(await screen.findByText(/まだ、定義がありません/)).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '探して取り込む', expanded: false }))
    await r.user.click(await within(section()).findByRole('button', { name: 'メーカー X-1 ほかのを取り込む' }))
    expect(await within(section()).findByRole('status')).toHaveTextContent('取り込みました：メーカー X-1 ほか')
    await waitFor(() => expect(within(results()[0]).getByText('取り込み済み')).toBeInTheDocument())
    expect(within(results()[0]).queryByRole('button', { name: /を取り込む$/ })).not.toBeInTheDocument()
    const mine = screen.getByRole('region', { name: '定義から置く' })
    expect(await within(mine).findByRole('button', { name: 'メーカー X-1 ほかのを置く' })).toBeInTheDocument()
    expect(calls.filter((c) => c.key === 'POST /api/definitions/3/copy')).toHaveLength(1)
  })

  test('「取り込む」を続けて 2 回押しても、送るのは 1 回', async () => {
    let finish!: (r: Response) => void
    const { calls } = await renderCatalog({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 3, mine: false, name: 'ほかの' })]),
      'POST /api/definitions/3/copy': () => new Promise<Response>((res) => (finish = res)),
    })
    const button = await within(section()).findByRole('button', { name: 'メーカー X-1 ほかのを取り込む' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
    expect(calls.filter((c) => c.key === 'POST /api/definitions/3/copy')).toHaveLength(1)
    finish(json({ definition: detailOf({ id: 20 }) }, 201))
    expect(await within(section()).findByRole('status')).toHaveTextContent('取り込みました')
  })

  test('取り込みに失敗したら、文（409 TOO_MANY は「登録できる数の上限です」）', async () => {
    const r = await renderCatalog({
      'GET /api/catalog?page=1': () => page([summaryOf({ id: 3, mine: false, name: 'ほかの' })]),
      'POST /api/definitions/3/copy': () => failure(409, 'TOO_MANY'),
    })
    await r.user.click(await within(section()).findByRole('button', { name: 'メーカー X-1 ほかのを取り込む' }))
    expect(await within(section()).findByRole('alert')).toHaveTextContent('登録できる数の上限です')
    expect(within(section()).getByRole('status')).toHaveTextContent('')
  })
})
