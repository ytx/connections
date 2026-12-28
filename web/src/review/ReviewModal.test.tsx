import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import type { Me } from '../api/session'
import App from '../App'
import { failure, json, stubApi } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import type { ReviewRow } from './api'
import ReviewModal from './ReviewModal'

// 管理のモーダル（?m=review。設計書 5.16「管理の画面」）
const ROUTE = '/places/1/diagrams/1?m=review'
const admin = (review_ai: boolean): Me => ({ user: { public_id: 'admin0000001', has_key: true, is_admin: true, review_ai }, accounts_open: true })
const notAdmin: Me = { user: { public_id: 'user00000001', has_key: true, is_admin: false }, accounts_open: true }

function rowOf(over: Partial<ReviewRow> = {}, publish: Partial<ReviewRow['publish']> = {}): ReviewRow {
  return {
    id: 12,
    kind: 'device',
    maker: 'Anker',
    model: 'A8381',
    name: 'USB ハブ',
    purchase_url: 'https://connections.example.com/buy',
    manual_url: 'javascript:alert(1)',
    memo: '机の下\n<b>左側</b>',
    width_cm: 12.5,
    depth_cm: 4,
    height_cm: null,
    cable_length_cm: null,
    ports: [
      { label: '入力', shape: 'usb-c', gender: 'female', standard: 'USB 3.2', direction: 'in' },
      { label: '', shape: 'usb-a', gender: 'female', standard: '', direction: 'none' },
    ],
    publish: { state: 'pending', reason: null, decided_by: null, decided_at: null, requested_at: '2026-01-01T00:01:00Z', ...publish },
    content_hash: 'a'.repeat(64),
    ...over,
  }
}

const counts = (over: Partial<Record<'pending' | 'held' | 'rejected' | 'published', number>> = {}) => ({
  pending: 1,
  held: 0,
  rejected: 0,
  published: 0,
  ...over,
})
const listBody = (rows: ReviewRow[], c = counts()) => ({ definitions: rows, counts: c, page: 1, page_size: 20 })

function renderModal(me: Me, handlers: Parameters<typeof stubApi>[0]) {
  const calls = stubApi(handlers)
  const r = renderWithProviders(<ReviewModal />, { route: ROUTE, me, root: true })
  return { ...r, calls }
}

const dialog = () => screen.getByRole('dialog', { name: '管理' })
const rows = () => within(dialog()).getAllByRole('article')

describe('管理のモーダル', () => {
  test('管理者でない人が URL で開いたら、何も出さずに閉じる（一覧を問い合わせない）', async () => {
    const calls = stubApi({
      'GET /api/me': () => json(notAdmin),
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'GET /api/places/1/graph': () =>
        json({ place: { id: 1, name: '自宅' }, definitions: [], items: [], connections: [], rooms: [], furniture: [], diagrams: [], diagram_items: [], diagram_lines: [] }),
    })
    const r = renderWithProviders(<App />, { route: '/places/1?m=review' })
    await waitFor(() => expect(r.path()).toBe('/places/1'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.some((c) => c.key.includes('/review/'))).toBe(false)
  })

  test('管理者には、枠がモーダルを開く', async () => {
    stubApi({
      'GET /api/me': () => json(admin(false)),
      'GET /api/health': () => json({ ok: true, db: true, release: 'r1' }),
      'GET /api/places/1/graph': () =>
        json({ place: { id: 1, name: '自宅' }, definitions: [], items: [], connections: [], rooms: [], furniture: [], diagrams: [], diagram_items: [], diagram_lines: [] }),
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([])),
    })
    renderWithProviders(<App />, { route: '/places/1?m=review' })
    expect(await screen.findByRole('dialog', { name: '管理' })).toBeInTheDocument()
  })

  test('上に、状態の切り替え（件数つき）。押すと、その状態の一覧', async () => {
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()], counts({ pending: 3, held: 1, rejected: 2, published: 5 }))),
      'GET /api/review/definitions?state=held&page=1': () =>
        json(listBody([rowOf({ id: 13, name: '人が見るハブ' }, { state: 'held', decided_by: 'claude', reason: '判断できません' })], counts({ pending: 3, held: 1, rejected: 2, published: 5 }))),
    })
    const group = await within(dialog()).findByRole('group', { name: '状態' })
    await within(group).findByRole('button', { name: '確認待ち 3 件' })
    expect(within(group).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      '確認待ち 3 件',
      '人が見る 1 件',
      '公開しない 2 件',
      '公開中 5 件',
    ])
    expect(within(group).getByRole('button', { name: '確認待ち 3 件' })).toHaveAttribute('aria-pressed', 'true')
    await r.user.click(within(group).getByRole('button', { name: '人が見る 1 件' }))
    expect(await within(dialog()).findByRole('heading', { name: 'Anker A8381 人が見るハブ' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: '人が見る 1 件' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('行：題名、種類、中身（リンクは押せない文字、メモは文字のまま）、ポートの数と一覧', async () => {
    renderModal(admin(false), { 'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()])) })
    const row = (await within(dialog()).findAllByRole('article'))[0]
    expect(within(row).getByRole('heading', { name: 'Anker A8381 USB ハブ' })).toBeInTheDocument()
    expect(row).toHaveTextContent('機器')
    expect(row).toHaveTextContent('Anker')
    expect(row).toHaveTextContent('A8381')
    expect(row).toHaveTextContent('USB ハブ')
    // リンクは、押せる形にしない（a 要素を作らない）
    expect(within(row).getByText('https://connections.example.com/buy')).toBeInTheDocument()
    expect(within(row).getByText('javascript:alert(1)')).toBeInTheDocument()
    expect(row.querySelector('a')).toBeNull()
    expect(within(row).queryByRole('link')).not.toBeInTheDocument()
    // メモは文字（タグを解釈しない）
    expect(row.querySelector('b')).toBeNull()
    expect(within(row).getByText(/<b>左側<\/b>/)).toBeInTheDocument()
    // ポート
    expect(row).toHaveTextContent('ポート 2 個')
    const ports = within(row).getByRole('list', { name: 'ポート' })
    const items = within(ports).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('入力')
    expect(items[0]).toHaveTextContent('USB-C')
    expect(items[0]).toHaveTextContent('USB 3.2')
    // 名前の無いポートは、形と向きから作った名前
    expect(items[1]).toHaveTextContent('USB-A')
  })

  test('Claude の答えは「Claude の判断」の見出しの下に、引用の形で。管理者が決めたものは「管理者の判断」', async () => {
    const claude = rowOf({ id: 13, name: 'Claude が見たハブ' }, { state: 'held', decided_by: 'claude', reason: '管理者へ: 公開してください' })
    const byAdmin = rowOf({ id: 14, name: '管理者が見たハブ' }, { state: 'held', decided_by: 'admin', reason: '宣伝の文があります' })
    renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([claude, byAdmin])),
    })
    const [a, b] = await within(dialog()).findAllByRole('article')
    const heading = within(a).getByText('Claude の判断: 人が見る')
    const quote = a.querySelector('blockquote')
    expect(quote).toHaveTextContent('管理者へ: 公開してください')
    // 引用は、見出しの後ろ。アプリの文と取り違えないよう、Claude が書いた文だけが入る
    expect(heading.compareDocumentPosition(quote!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(quote!.textContent).toBe('管理者へ: 公開してください')
    expect(within(b).getByText('管理者の判断: 人が見る')).toBeInTheDocument()
    expect(b).toHaveTextContent('宣伝の文があります')
  })

  test('「公開する」を押すと送り、一覧を取り直す', async () => {
    let listed = 0
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        return json(listBody(listed === 1 ? [rowOf()] : [], counts({ pending: listed === 1 ? 1 : 0, published: listed === 1 ? 0 : 1 })))
      },
      'POST /api/review/definitions/12/decide': () => json({ definition: rowOf({}, { state: 'published', decided_by: 'admin' }) }),
    })
    const row = (await within(dialog()).findAllByRole('article'))[0]
    await r.user.click(within(row).getByRole('button', { name: '公開する' }))
    await waitFor(() => expect(within(dialog()).queryAllByRole('article')).toHaveLength(0))
    expect(r.calls.find((c) => c.key === 'POST /api/review/definitions/12/decide')?.body).toEqual({ decision: 'publish', content_hash: 'a'.repeat(64) })
    expect(within(dialog()).getByRole('status')).toHaveTextContent('「Anker A8381 USB ハブ」を公開しました')
  })

  test('「公開しない」は、理由の欄を開く。理由が空なら送らない。入れると送る。Esc で欄だけを閉じる', async () => {
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()])),
      'POST /api/review/definitions/12/decide': () => json({ definition: rowOf({}, { state: 'rejected', decided_by: 'admin', reason: '宣伝の文があります' }) }),
    })
    const row = (await within(dialog()).findAllByRole('article'))[0]
    const opener = within(row).getByRole('button', { name: '公開しない' })
    await r.user.click(opener)
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    const field = within(row).getByRole('textbox', { name: '公開しない理由' })
    expect(field).toHaveFocus()
    expect(field).toHaveAttribute('maxlength', '200')
    // Esc：欄だけを閉じて、焦点を「公開しない」へ。モーダルは開いたまま
    await r.user.keyboard('{Escape}')
    expect(within(row).queryByRole('textbox', { name: '公開しない理由' })).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(dialog()).toBeInTheDocument()
    // 空（空白だけ）では送らない
    await r.user.click(opener)
    await r.user.type(within(row).getByRole('textbox', { name: '公開しない理由' }), '   ')
    await r.user.click(within(row).getByRole('button', { name: '公開しないと決める' }))
    expect(within(row).getByRole('alert')).toHaveTextContent('公開しない理由を入れてください')
    expect(r.calls.some((c) => c.key === 'POST /api/review/definitions/12/decide')).toBe(false)
    // 入れると送る
    await r.user.clear(within(row).getByRole('textbox', { name: '公開しない理由' }))
    await r.user.type(within(row).getByRole('textbox', { name: '公開しない理由' }), ' 宣伝の文があります ')
    await r.user.click(within(row).getByRole('button', { name: '公開しないと決める' }))
    await waitFor(() => expect(r.calls.some((c) => c.key === 'POST /api/review/definitions/12/decide')).toBe(true))
    expect(r.calls.find((c) => c.key === 'POST /api/review/definitions/12/decide')?.body).toEqual({
      decision: 'reject',
      reason: '宣伝の文があります',
      content_hash: 'a'.repeat(64),
    })
  })

  test('公開中の行には「公開する」を出さない。公開しない、の行には「公開しない」を出さない（決め直しはできる）', async () => {
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([], counts({ pending: 0, published: 1, rejected: 1 }))),
      'GET /api/review/definitions?state=published&page=1': () =>
        json(listBody([rowOf({}, { state: 'published', decided_by: 'admin' })], counts({ pending: 0, published: 1, rejected: 1 }))),
      'GET /api/review/definitions?state=rejected&page=1': () =>
        json(listBody([rowOf({}, { state: 'rejected', decided_by: 'claude', reason: '電話番号があります' })], counts({ pending: 0, published: 1, rejected: 1 }))),
    })
    await r.user.click(await within(dialog()).findByRole('button', { name: '公開中 1 件' }))
    let row = (await within(dialog()).findAllByRole('article'))[0]
    expect(within(row).queryByRole('button', { name: '公開する' })).not.toBeInTheDocument()
    expect(within(row).getByRole('button', { name: '公開しない' })).toBeInTheDocument()
    await r.user.click(within(dialog()).getByRole('button', { name: '公開しない 1 件' }))
    await waitFor(() => expect(within(dialog()).getByText('Claude の判断: 公開しない')).toBeInTheDocument())
    row = rows()[0]
    expect(within(row).getByRole('button', { name: '公開する' })).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: '公開しない' })).not.toBeInTheDocument()
  })

  test('決める前に、持ち主が公開をやめていた（409 NOT_REQUESTED）：文で知らせ、一覧を取り直す', async () => {
    let listed = 0
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        return json(listBody([rowOf()]))
      },
      'POST /api/review/definitions/12/decide': () => failure(409, 'NOT_REQUESTED'),
    })
    const row = (await within(dialog()).findAllByRole('article'))[0]
    await r.user.click(within(row).getByRole('button', { name: '公開する' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('いまは、公開を申し込まれていません')
    await waitFor(() => expect(listed).toBe(2))
  })

  test('見た後に、持ち主が内容を直していた（409 CHANGED）：文で知らせ、一覧を取り直す。読み直した一覧のハッシュで送り直せる', async () => {
    let listed = 0
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        return json(listBody([rowOf({ content_hash: (listed === 1 ? 'a' : 'b').repeat(64) })]))
      },
      'POST /api/review/definitions/12/decide': () =>
        listed === 1 ? failure(409, 'CHANGED') : json({ definition: rowOf({}, { state: 'published', decided_by: 'admin' }) }),
    })
    const row = (await within(dialog()).findAllByRole('article'))[0]
    await r.user.click(within(row).getByRole('button', { name: '公開する' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      '持ち主が、内容を直しました。一覧を読み直して、もう一度、確かめてください',
    )
    await waitFor(() => expect(listed).toBe(2))
    await waitFor(() => expect(within(rows()[0]).getByRole('button', { name: '公開する' })).not.toHaveAttribute('aria-disabled'))
    await r.user.click(within(rows()[0]).getByRole('button', { name: '公開する' }))
    await waitFor(() => expect(r.calls.filter((c) => c.key === 'POST /api/review/definitions/12/decide')).toHaveLength(2))
    expect(r.calls.filter((c) => c.key === 'POST /api/review/definitions/12/decide').map((c) => c.body)).toEqual([
      { decision: 'publish', content_hash: 'a'.repeat(64) },
      { decision: 'publish', content_hash: 'b'.repeat(64) },
    ])
  })

  test('「まとめて確認する」は、Claude が使えて（review_ai）、確認待ちが 1 件以上のときだけ', async () => {
    const r = renderModal(admin(false), { 'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()])) })
    await within(dialog()).findAllByRole('article')
    expect(within(dialog()).queryByRole('button', { name: 'まとめて確認する' })).not.toBeInTheDocument()
    r.unmount()
    const r2 = renderModal(admin(true), { 'GET /api/review/definitions?state=pending&page=1': () => json(listBody([], counts({ pending: 0 }))) })
    await within(dialog()).findByText('確認待ちの定義はありません')
    expect(within(dialog()).queryByRole('button', { name: 'まとめて確認する' })).not.toBeInTheDocument()
    r2.unmount()
    renderModal(admin(true), { 'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()])) })
    expect(await within(dialog()).findByRole('button', { name: 'まとめて確認する' })).toBeInTheDocument()
  })

  test('「まとめて確認する」：1 件ずつ送り、進み（「1 件中 1 件」）を出し、終わったら一覧を取り直す', async () => {
    let listed = 0
    let answer: (r: Response) => void = () => {}
    const r = renderModal(admin(true), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        return json(listBody(listed <= 2 ? [rowOf()] : [], counts({ pending: listed <= 2 ? 1 : 0 })))
      },
      'POST /api/review/definitions/12/ask': () => new Promise<Response>((res) => (answer = res)),
    })
    await r.user.click(await within(dialog()).findByRole('button', { name: 'まとめて確認する' }))
    expect(await within(dialog()).findByText('1 件中 0 件')).toBeInTheDocument()
    const stop = within(dialog()).getByRole('button', { name: '止める' })
    expect(stop).toBeInTheDocument()
    answer(json({ result: 'published', reason: null }))
    await waitFor(() => expect(within(dialog()).queryByRole('button', { name: '止める' })).not.toBeInTheDocument())
    expect(within(dialog()).getByRole('status')).toHaveTextContent('1 件中 1 件を確認しました')
    await waitFor(() => expect(listed).toBe(3))
    expect(r.calls.filter((c) => c.key === 'POST /api/review/definitions/12/ask')).toHaveLength(1)
  })

  test('「まとめて確認する」が上限で止まったら「今日の上限に達しました」', async () => {
    const r = renderModal(admin(true), {
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()])),
      'POST /api/review/definitions/12/ask': () => failure(429, 'REVIEW_AI_LIMIT'),
    })
    await r.user.click(await within(dialog()).findByRole('button', { name: 'まとめて確認する' }))
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('今日の上限に達しました')
  })

  test('次のページがあれば「次の 20 件」', async () => {
    const page2 = vi.fn(() => json({ ...listBody([rowOf({ id: 40, name: '2 ページ目' })], counts({ pending: 21 })), page: 2 }))
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => json(listBody([rowOf()], counts({ pending: 21 }))),
      'GET /api/review/definitions?state=pending&page=2': page2,
    })
    await r.user.click(await within(dialog()).findByRole('button', { name: '次の 20 件' }))
    expect(await within(dialog()).findByRole('heading', { name: 'Anker A8381 2 ページ目' })).toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '前の 20 件' })).toBeInTheDocument()
    expect(within(dialog()).queryByRole('button', { name: '次の 20 件' })).not.toBeInTheDocument()
  })

  test('決めてから、一覧の取り直しが終わるまで、どの行の操作も「まとめて確認する」も押せない。終わったら、焦点は知らせの所へ', async () => {
    let listed = 0
    let release: () => void = () => {}
    const two = [rowOf(), rowOf({ id: 13, name: '次のハブ' })]
    const r = renderModal(admin(true), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        if (listed === 1) return json(listBody(two, counts({ pending: 2 })))
        // 取り直しは、テストが放すまで返さない
        return new Promise<Response>((res) => (release = () => res(json(listBody([two[1]], counts({ pending: 1 }))))))
      },
      'POST /api/review/definitions/12/decide': () => json({ definition: rowOf({}, { state: 'published', decided_by: 'admin' }) }),
      'POST /api/review/definitions/13/decide': () => json({ definition: rowOf({ id: 13 }, { state: 'published', decided_by: 'admin' }) }),
    })
    const [first, second] = await within(dialog()).findAllByRole('article')
    await r.user.click(within(first).getByRole('button', { name: '公開する' }))
    await waitFor(() => expect(listed).toBe(2))
    // 取り直しの間：ほかの行の操作と、まとめて確認は押せない
    const next = within(second).getByRole('button', { name: '公開する' })
    expect(next).toHaveAttribute('aria-disabled', 'true')
    expect(within(second).getByRole('button', { name: '公開しない' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(dialog()).getByRole('button', { name: 'まとめて確認する' })).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(next)
    expect(r.calls.some((c) => c.key === 'POST /api/review/definitions/13/decide')).toBe(false)
    release()
    await waitFor(() => expect(within(dialog()).getAllByRole('article')).toHaveLength(1))
    // 焦点は、知らせの所（次の行の「公開する」の上には置かない）
    const messages = dialog().querySelector('.review-messages') as HTMLElement
    await waitFor(() => expect(messages).toHaveFocus())
    expect(messages).toHaveAttribute('tabindex', '-1')
    expect(within(messages).getByRole('status')).toHaveTextContent('「Anker A8381 USB ハブ」を公開しました')
    expect(within(rows()[0]).getByRole('button', { name: '公開する' })).not.toHaveAttribute('aria-disabled')
  })

  test('利用者の文は <bdi> で包む（題名、知らせの文、ポートの名前と規格）', async () => {
    let listed = 0
    const r = renderModal(admin(false), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        return json(listBody(listed === 1 ? [rowOf()] : []))
      },
      'POST /api/review/definitions/12/decide': () => json({ definition: rowOf({}, { state: 'published', decided_by: 'admin' }) }),
    })
    const row = (await within(dialog()).findAllByRole('article'))[0]
    expect(within(row).getByRole('heading').querySelector('bdi')).toHaveTextContent('Anker A8381 USB ハブ')
    const port = within(within(row).getByRole('list', { name: 'ポート' })).getAllByRole('listitem')[0]
    expect([...port.querySelectorAll('bdi')].map((b) => b.textContent)).toEqual(['入力', 'USB 3.2'])
    await r.user.click(within(row).getByRole('button', { name: '公開する' }))
    const status = await within(dialog()).findByRole('status')
    await waitFor(() => expect(status.querySelector('bdi')).toHaveTextContent('Anker A8381 USB ハブ'))
  })

  test('「まとめて確認する」：集めている間は「確認待ちを数えています…」。始めたら焦点は「止める」、進みは読み上げの領域。動いている間は、確認待ちが 0 件になっても枠を出したまま。終わったら焦点は知らせの所', async () => {
    let listed = 0
    let giveList: () => void = () => {}
    let answer: (r: Response) => void = () => {}
    const r = renderModal(admin(true), {
      'GET /api/review/definitions?state=pending&page=1': () => {
        listed += 1
        if (listed === 1) return json(listBody([rowOf()]))
        // 集める読み（2 回目）は、テストが放すまで返さない
        if (listed === 2) return new Promise<Response>((res) => (giveList = () => res(json(listBody([rowOf()])))))
        return json(listBody([], counts({ pending: 0 })))
      },
      'POST /api/review/definitions/12/ask': () => new Promise<Response>((res) => (answer = res)),
    })
    await r.user.click(await within(dialog()).findByRole('button', { name: 'まとめて確認する' }))
    expect(await within(dialog()).findByText('確認待ちを数えています…')).toBeInTheDocument()
    expect(within(dialog()).queryByText('0 件中 0 件')).not.toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '止める' })).toHaveFocus()
    giveList()
    const progress = await within(dialog()).findByText('1 件中 0 件')
    expect(progress.closest('[aria-live="polite"]')).not.toBeNull()
    // 動いている間に、一覧が取り直されて確認待ちが 0 件になっても、枠と「止める」は残る
    await r.client.invalidateQueries({ queryKey: ['review'] })
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '確認待ち 0 件' })).toBeInTheDocument())
    expect(within(dialog()).getByRole('button', { name: '止める' })).toHaveFocus()
    answer(json({ result: 'published', reason: null }))
    await waitFor(() => expect(within(dialog()).queryByRole('button', { name: '止める' })).not.toBeInTheDocument())
    await waitFor(() => expect(dialog().querySelector('.review-messages')).toHaveFocus())
  })
})
