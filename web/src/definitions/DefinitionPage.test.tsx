import { fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { detailOf, failure, json, stubApi } from '../test/definitions'
import { BASE, renderDefModal } from '../test/defModals'
import { registerBehindPresenter, tellBehind, useBehindNotice } from './behindNotice'

// 戻った先（「定義」のモーダルの一覧）に出す知らせの、いまの値
function getBehind() {
  const { result, unmount } = renderHook(() => useBehindNotice())
  const v = result.current
  unmount()
  tellBehind(null)
  return v
}

// 後ろに出す側（「足す」の一覧）がある形にする（無ければ、知らせは捨てられる）
let unregister = () => {}
beforeEach(() => {
  unregister = registerBehindPresenter()
})
afterEach(() => unregister())

function renderPage(search = '?m=def:1') {
  return renderDefModal(search)
}

// 定義の内容のモーダル（?m=def:{id}）。区切り 8 までの定義のページ（/definitions/{id}）の確かめを、モーダルへ移した
describe('定義の内容のモーダル', () => {
  test('内容を出す。自分の定義なら「変更する」と「定義を消す」', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    renderPage()
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '変更する' })).toHaveAttribute('href', `${BASE}?m=def-edit:1`)
    expect(screen.getByRole('button', { name: '定義を消す' })).toBeInTheDocument()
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
    // 向き（形に合った言葉。USB-C の in は「デバイス」。指定なしは「—」）
    const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent)
    expect(within(rows[0]).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['表示名', '形', 'オスとメス', '向き', '規格'])
    expect(cellsOf(rows[1])).toEqual(['入力', 'USB-C', 'メス', 'デバイス', 'USB 3.2 Gen 2'])
    expect(cellsOf(rows[2])).toEqual(['出力 1', 'USB-A', 'メス', '—', '—'])
  })

  test('製品名が空なら、見出しは「メーカー 型番」、製品名の欄は型番。名前の無いポートは、作った名前。向きは形に合った言葉', async () => {
    const ports = [
      { port_key: '1111111111111111', label: '', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' as const },
      { port_key: '2222222222222222', label: '', shape: 'hdmi', gender: 'female', standard: '', direction: 'in' as const },
      { port_key: '3333333333333333', label: '', shape: 'ac', gender: 'male', standard: '', direction: 'in' as const },
      { port_key: '4444444444444444', label: '', shape: 'usb-a', gender: 'female', standard: '', direction: 'out' as const },
    ]
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ name: '', ports }) }) })
    renderPage()
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1' })).toBeInTheDocument()
    const nameRow = screen.getByText('製品名', { selector: 'dt' }).parentElement as HTMLElement
    expect(within(nameRow).getByRole('definition')).toHaveTextContent('X-1')
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    const cells = rows.map((row) => within(row).getAllByRole('cell').map((c) => c.textContent))
    expect(cells.map((c) => [c[0], c[3]])).toEqual([
      ['HDMI 入力 1', '入力'],
      ['HDMI 入力 2', '入力'],
      ['AC（コンセント） 受電', '受電'],
      ['USB-A ホスト', 'ホスト'],
    ])
  })

  test('ほかの人の定義なら、「変更する」も「定義を消す」も出ない', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }) })
    renderPage()
    await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    expect(screen.queryByRole('link', { name: '変更する' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '定義を消す' })).not.toBeInTheDocument()
  })

  test('汎用の定義なら、見出しの下に「汎用」の印と「取り込む」。ほかの人の定義には印を出さない', async () => {
    stubApi({
      'GET /api/definitions/1': () =>
        json({ definition: detailOf({ mine: false, generic: true, maker: '', model: '', name: 'HDMI ケーブル', item_count: null }) }),
    })
    renderPage()
    await screen.findByRole('dialog', { name: 'HDMI ケーブル' })
    expect(screen.getByText('汎用', { exact: true })).toHaveClass('badge')
    expect(screen.getByRole('button', { name: '取り込む' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '変更する' })).not.toBeInTheDocument()
  })

  test('ふつうの定義には「汎用」の印を出さない', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }) })
    renderPage()
    await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    expect(screen.queryByText('汎用', { exact: true })).not.toBeInTheDocument()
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

  test('「定義を消す」を押すと確認の文（焦点は「やめる」）。もう 1 回押すと消して、モーダルを閉じる。「定義」のモーダルから積んで開いたのでなければ、戻る先に知らせは書かない', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'DELETE /api/definitions/1': () => json({ ok: true }),
    })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '定義を消す' }))
    expect(screen.getByText('この定義を消します。元に戻せません')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'やめる' })).toHaveFocus()
    expect(calls.map((c) => c.key)).not.toContain('DELETE /api/definitions/1')
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe(BASE)
    // 消した後に、内容を取り直さない（「見つかりません」を出さない）
    expect(calls.map((c) => c.key)).toEqual(['GET /api/definitions/1', 'DELETE /api/definitions/1'])
    expect(r.client.getQueryData(['definitions', 'detail', 1])).toBeUndefined()
    // 「定義」のモーダルから積んで開いたときの知らせは、app/definitionsFlow.test.tsx で確かめる
    expect(getBehind()).toBeNull()
  })

  test('削除に失敗したら、文を出して、ページに残る', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'DELETE /api/definitions/1': () => failure(403, 'FORBIDDEN'),
    })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '定義を消す' }))
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    expect(await screen.findByText('この操作は、できません')).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
  })

  test('実物があれば、「定義を消す」を出さず、実物の数と、消すための手順を出す', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ item_count: 3 }) }) })
    renderPage()
    expect(await screen.findByText('この定義の実物が 3 個あります。実物を消すと、定義を消せます')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '定義を消す' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '変更する' })).toBeInTheDocument()
  })

  test('実物が 0 個なら、実物の文は出さない。ほかの人の定義（null）でも出さない', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ item_count: 0 }) }) })
    const r = renderPage()
    expect(await screen.findByRole('button', { name: '定義を消す' })).toBeInTheDocument()
    expect(screen.queryByText(/この定義の実物が/)).not.toBeInTheDocument()
    r.unmount()
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false, item_count: null }) }) })
    renderPage()
    await screen.findByRole('button', { name: '取り込む' })
    expect(screen.queryByText(/この定義の実物が/)).not.toBeInTheDocument()
  })

  test('削除が 409 DEFINITION_IN_USE なら、その文を出して、ページに残る', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'DELETE /api/definitions/1': () => failure(409, 'DEFINITION_IN_USE'),
    })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '定義を消す' }))
    await r.user.click(screen.getByRole('button', { name: '削除を確定する' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('この定義の実物があるので、消せません')
    expect(r.path()).toBe(`${BASE}?m=def:1`)
  })

  test('404（無い定義・ほかの人の隠した定義）なら「定義が見つかりません」。閉じるボタンで閉じる', async () => {
    stubApi({ 'GET /api/definitions/1': () => failure(404, 'NOT_FOUND') })
    const r = renderPage()
    const dialog = await screen.findByRole('dialog', { name: '定義が見つかりません' })
    await r.user.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(r.path()).toBe(BASE)
  })

  test('数でない id（?m=def:abc）は、問い合わせず、モーダルを開かない', async () => {
    const calls = stubApi({})
    const r = renderPage('?m=def:abc')
    await waitFor(() => expect(r.path()).toBe(BASE))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  test('ほかの人の定義で「取り込む」を押すと、写しを作り、その内容のモーダルへ移る（?m= を置き換える）', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }),
      'POST /api/definitions/1/copy': () => json({ definition: detailOf({ id: 20, name: '写し', source: { id: 1, version: 3, latest_version: 3, has_update: false, generic: false } }) }, 201),
      'GET /api/definitions/20': () => json({ definition: detailOf({ id: 20, name: '写し', source: { id: 1, version: 3, latest_version: 3, has_update: false, generic: false } }) }),
    })
    const r = renderPage()
    r.client.setQueryData(['definitions', 'catalog', { q: '', kind: '', page: 1 }], { definitions: [], page: 1, has_more: false })
    await r.user.click(await screen.findByRole('button', { name: '取り込む' }))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 写し' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:20`)
    expect(calls.filter((c) => c.key === 'POST /api/definitions/1/copy')).toHaveLength(1)
    // 探すの結果（取り込み済みの印）は取り直す
    expect(r.client.getQueryState(['definitions', 'catalog', { q: '', kind: '', page: 1 }])?.isInvalidated).toBe(true)
  })

  test('「取り込む」を続けて 2 回押しても、送るのは 1 回', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }),
      'POST /api/definitions/1/copy': () => new Promise<Response>((res) => (finish = res)),
      'GET /api/definitions/20': () => json({ definition: detailOf({ id: 20, name: '写し' }) }),
    })
    const r = renderPage()
    const button = await screen.findByRole('button', { name: '取り込む' })
    // 描き直しを待たずに、続けて 2 回
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
    // 送っている間は、閉じない（閉じるボタンも aria-disabled）
    expect(screen.getByRole('button', { name: '閉じる' })).toHaveAttribute('aria-disabled', 'true')
    expect(calls.filter((c) => c.key === 'POST /api/definitions/1/copy')).toHaveLength(1)
    finish(json({ definition: detailOf({ id: 20, name: '写し' }) }, 201))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 写し' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:20`)
    expect(calls.filter((c) => c.key === 'POST /api/definitions/1/copy')).toHaveLength(1)
  })

  test('取り込みに失敗したら、文を出して、ページに残る', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }),
      'POST /api/definitions/1/copy': () => failure(409, 'TOO_MANY'),
    })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '取り込む' }))
    expect(await screen.findByText('登録できる数の上限です')).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
  })

  test('写しを持っているなら、「この定義は、取り込み済みです」と、写しへのリンク、差分へのリンク、「もう 1 つ写しを作る」', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false, my_copy_ids: [7] }) }),
      'POST /api/definitions/1/copy': () => json({ definition: detailOf({ id: 21 }) }, 201),
      'GET /api/definitions/21': () => json({ definition: detailOf({ id: 21 }) }),
    })
    const r = renderPage()
    expect(await screen.findByText('この定義は、取り込み済みです')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '取り込む' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '写しを開く' })).toHaveAttribute('href', `${BASE}?m=def:7`)
    expect(screen.getByRole('link', { name: '写しに、この定義の内容を取り込む' })).toHaveAttribute('href', `${BASE}?m=def-merge:7&other=1`)
    await r.user.click(screen.getByRole('button', { name: 'もう 1 つ写しを作る' }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:21`))
    await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    expect(calls.filter((c) => c.key === 'POST /api/definitions/1/copy')).toHaveLength(1)
  })

  test('写しが 2 つなら、写しごとに番号を付けたリンク', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false, my_copy_ids: [7, 8] }) }) })
    renderPage()
    expect(await screen.findByRole('link', { name: '写し 2 を開く' })).toHaveAttribute('href', `${BASE}?m=def:8`)
    expect(screen.getByRole('link', { name: '写し 1 に、この定義の内容を取り込む' })).toHaveAttribute('href', `${BASE}?m=def-merge:7&other=1`)
  })

  test('自分の定義で、取り込み元に更新があれば、「取り込み元」と「更新があります」と、差分へのリンク', async () => {
    stubApi({
      'GET /api/definitions/1': () =>
        json({ definition: detailOf({ source: { id: 9, version: 2, latest_version: 3, has_update: true, generic: false } }) }),
    })
    renderPage()
    const region = await screen.findByRole('region', { name: '取り込み元' })
    expect(within(region).getByRole('link', { name: '取り込み元の定義を開く' })).toHaveAttribute('href', `${BASE}?m=def:9`)
    expect(within(region).getByText('更新があります')).toBeInTheDocument()
    expect(within(region).getByRole('link', { name: '更新を確かめる' })).toHaveAttribute('href', `${BASE}?m=def-merge:1&other=9`)
    // 自分の定義には「取り込む」は出ない
    expect(screen.queryByRole('button', { name: '取り込む' })).not.toBeInTheDocument()
  })

  test('取り込み元に更新が無ければ、「更新があります」は出ない', async () => {
    stubApi({
      'GET /api/definitions/1': () =>
        json({ definition: detailOf({ source: { id: 9, version: 3, latest_version: 3, has_update: false, generic: false } }) }),
    })
    renderPage()
    const region = await screen.findByRole('region', { name: '取り込み元' })
    expect(within(region).queryByText('更新があります')).not.toBeInTheDocument()
    expect(within(region).getByRole('link', { name: '更新を確かめる' })).toBeInTheDocument()
  })

  test('この定義から作られた写しが 2 つなら 2 行。それぞれに差分へのリンク（相手はその写し）', async () => {
    stubApi({
      'GET /api/definitions/1': () =>
        json({
          definition: detailOf({
            copies: [
              { id: 30, version: 1, port_count: 2, updated_at: '2026-02-01T12:00:00Z' },
              { id: 31, version: 4, port_count: 5, updated_at: '2026-03-01T12:00:00Z' },
            ],
          }),
        }),
    })
    renderPage()
    const region = await screen.findByRole('region', { name: 'この定義から作られた写し' })
    const rows = within(region).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('版 1')
    expect(rows[0]).toHaveTextContent('ポート 2')
    expect(rows[0]).toHaveTextContent('2026/02/01')
    expect(within(rows[1]).getByRole('link', { name: 'この写しの内容を取り込む' })).toHaveAttribute('href', `${BASE}?m=def-merge:1&other=31`)
  })

  test('写しが無く、取り込み元も無ければ、その節は出さない', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    renderPage()
    await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    expect(screen.queryByRole('region', { name: 'この定義から作られた写し' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '取り込み元' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '取り込む' })).not.toBeInTheDocument()
  })

  test('「変更する」を押すと、?m= を置き換えて、変更のモーダルへ移る（重ねない）', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderPage()
    await r.user.click(await screen.findByRole('link', { name: '変更する' }))
    expect(await screen.findByRole('dialog', { name: '定義を変更' })).toBeInTheDocument()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(r.path()).toBe(`${BASE}?m=def-edit:1`)
  })

  test('削除の確かめで Esc → 確かめだけが閉じ、モーダルは残る。焦点は「定義を消す」へ戻る', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderPage()
    await r.user.click(await screen.findByRole('button', { name: '定義を消す' }))
    await r.user.keyboard('{Escape}')
    expect(screen.queryByText('この定義を消します。元に戻せません')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '定義を消す' })).toHaveFocus()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
  })

  test('閉じるボタンで、?m= が外れる', async () => {
    stubApi({ 'GET /api/definitions/1': () => json({ definition: detailOf() }) })
    const r = renderPage()
    await r.user.click(within(await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).getByRole('button', { name: '閉じる' }))
    expect(r.path()).toBe(BASE)
  })
})
