import { act, screen, waitFor, within } from '@testing-library/react'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Outcome } from '../../places/outcome'
import DiagramAddTab from '../../places/diagram/DiagramAddTab'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { renderWithActions } from '../../test/diagram'
import { graphDefinitionOf, graphOf, itemOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import { tellBehind } from '../behindNotice'
import type { Summary } from '../types'
import DefinitionPanels from './DefinitionPanels'

const ROUTE = '/places/1/diagrams/1'

const mine = [
  summaryOf({ id: 1, kind: 'device', maker: 'メーカー', model: 'PC-1', name: 'パソコン', port_count: 4 }),
  summaryOf({ id: 2, kind: 'device', maker: 'メーカー', model: 'MON-27', name: 'モニター' }),
  summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2, updated_at: '2026-03-04T12:00:00Z' }),
  summaryOf({ id: 4, kind: 'adapter', maker: '', model: '', name: '変換アダプタ', port_count: 2 }),
]

// 履歴の state（モーダルの印）を見る
const seen: { state: unknown } = { state: null }
function StateProbe() {
  const state = useLocation().state
  useEffect(() => {
    seen.state = state
  })
  return null
}

// 「足す」の定義の 2 つの節だけを描く。置く動きは、にせもの（onPlace）
function renderPanels(handlers: Parameters<typeof stubApi>[0], o: { onPlace?: (d: Summary) => Promise<Outcome>; cannotPlace?: (d: Summary) => string | null } = {}) {
  const calls = stubApi(handlers)
  const onPlace = vi.fn(o.onPlace ?? (() => Promise.resolve<Outcome>({ ok: true })))
  const r = renderWithProviders(
    <>
      <DefinitionPanels busy={false} onPlace={onPlace} cannotPlace={o.cannotPlace} />
      <StateProbe />
    </>,
    { route: ROUTE, me: signedIn },
  )
  return { ...r, calls, onPlace }
}

const section = () => screen.getByRole('region', { name: '定義から置く' })
const rows = () => within(within(section()).getByRole('list', { name: '自分の定義' })).getAllByRole('listitem')

afterEach(() => tellBehind(null))

describe('「定義から置く」（自分の定義の一覧）', () => {
  test('公開中の行にだけ、小さな印（アイコン。読み上げの名前「公開中」）。ほかの状態は、行に出さない', async () => {
    const states = ['published', 'private', 'pending', 'rejected', 'held'] as const
    const defs = states.map((state, i) => summaryOf({ id: i + 1, maker: '', model: '', name: `定義 ${state}`, publish: { state, reason: null } }))
    renderPanels({ 'GET /api/definitions': () => json({ definitions: defs }) })
    const items = await within(section()).findAllByRole('listitem')
    expect(items).toHaveLength(5)
    const mark = within(items[0]).getByRole('img', { name: '公開中' })
    expect(mark).toHaveAttribute('title', '公開中')
    // 印は、行のアイコンと同じ扱い（svg は飾り）
    expect(mark.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    for (const item of items.slice(1)) {
      expect(within(item).queryByRole('img', { name: '公開中' })).not.toBeInTheDocument()
      expect(item).not.toHaveTextContent(/公開|確認/)
    }
  })

  test('1 個ずつ 1 行。種類のアイコン、題名（押すと内容のモーダル）、ポートの数、直した日、置くボタン。開いても、焦点は動かさない', async () => {
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    const items = await within(section()).findAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(document.body).toHaveFocus()
    expect(within(items[0]).getByRole('img', { name: '機器' })).toBeInTheDocument()
    expect(within(items[0]).getByRole('link', { name: 'メーカー PC-1 パソコン' })).toHaveAttribute('href', `${ROUTE}?m=def:1`)
    expect(within(items[0]).getByRole('link', { name: 'メーカー PC-1 パソコン' })).toHaveAttribute('title', 'メーカー PC-1 パソコン')
    expect(items[0]).toHaveTextContent('ポート 4')
    expect(items[0]).toHaveTextContent('2026/01/01')
    expect(within(items[0]).getByRole('button', { name: 'メーカー PC-1 パソコンを置く' })).toBeInTheDocument()
    expect(within(items[2]).getByRole('img', { name: 'ケーブル' })).toBeInTheDocument()
    expect(items[2]).toHaveTextContent('2026/03/04')
    expect(within(items[3]).getByRole('img', { name: 'アダプタ' })).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: '新しく登録する' })).toBeInTheDocument()
    // 置く・題名のリンクには、行のメタ（ポートの数・日付）を説明に結び付ける（同じ題名の行を見分けるため）
    expect(within(items[0]).getByRole('button', { name: 'メーカー PC-1 パソコンを置く' })).toHaveAccessibleDescription('ポート 4・2026/01/01')
    expect(within(items[0]).getByRole('link', { name: 'メーカー PC-1 パソコン' })).toHaveAccessibleDescription('ポート 4・2026/01/01')
  })

  test('同じ名前の操作（ボタンとリンク）が並ばない。更新のある定義が 2 つでも、「更新があります」のリンクは定義ごとに名前が違い、見える文字を含む', async () => {
    const updated = (id: number, name: string, other: number) =>
      summaryOf({ id, kind: 'device', maker: '', model: '', name, source: { id: other, version: 1, latest_version: 2, has_update: true, generic: false } })
    renderPanels({ 'GET /api/definitions': () => json({ definitions: [...mine, updated(7, 'ハブ A', 70), updated(8, 'ハブ B', 80)] }) })
    await within(section()).findAllByRole('listitem')
    const named = [...within(section()).getAllByRole('button'), ...within(section()).getAllByRole('link')].map(
      (el) => el.getAttribute('aria-label') ?? el.textContent,
    )
    expect(named.filter((n, i) => named.indexOf(n) !== i)).toEqual([])
    const a = within(section()).getByRole('link', { name: 'ハブ Aに更新があります。差分を確かめる' })
    expect(a).toHaveTextContent('更新があります')
    expect(a).toHaveAttribute('href', `${ROUTE}?m=def-merge:7&other=70`)
    expect(within(section()).getByRole('link', { name: 'ハブ Bに更新があります。差分を確かめる' })).toHaveAttribute('href', `${ROUTE}?m=def-merge:8&other=80`)
  })

  test('取り込み元に更新があるものに「更新があります」（差分のモーダルへのリンク）。汎用から取り込んだものは、題名の後に「（汎用）」', async () => {
    renderPanels({
      'GET /api/definitions': () =>
        json({
          definitions: [
            summaryOf({ id: 2, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', source: { id: 9, version: 1, latest_version: 2, has_update: true, generic: false } }),
            summaryOf({ id: 3, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', source: { id: 90, version: 1, latest_version: 1, has_update: false, generic: true } }),
            summaryOf({ id: 5, kind: 'device', maker: 'メーカー', model: 'TV-1', name: 'テレビ' }),
          ],
        }),
    })
    const items = await within(section()).findAllByRole('listitem')
    expect(within(items[0]).getByRole('link', { name: 'HDMI ケーブルに更新があります。差分を確かめる' })).toHaveAttribute('href', `${ROUTE}?m=def-merge:2&other=9`)
    expect(within(items[0]).getByRole('link', { name: 'HDMI ケーブル' })).toBeInTheDocument()
    expect(items[0]).not.toHaveTextContent('（汎用）')
    expect(within(items[1]).getByRole('link', { name: 'HDMI ケーブル（汎用）' })).toHaveAttribute('href', `${ROUTE}?m=def:3`)
    expect(within(items[1]).getByRole('button', { name: 'HDMI ケーブル（汎用）を置く' })).toBeInTheDocument()
    expect(within(items[1]).queryByText('更新があります')).not.toBeInTheDocument()
    expect(within(items[2]).queryByText('更新があります')).not.toBeInTheDocument()
  })

  test('言葉で絞る（種類の名前、メーカー、型番、製品名。空白で区切った語のすべて）。当てはまらなければ、その文', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    const box = within(section()).getByRole('searchbox', { name: '定義を語で絞る' })
    await r.user.type(box, 'mon')
    expect(rows().map((li) => within(li).getByRole('link').textContent)).toEqual(['メーカー MON-27 モニター'])
    await r.user.clear(box)
    await r.user.type(box, 'ケーブル hdmi')
    expect(rows().map((li) => within(li).getByRole('link').textContent)).toEqual(['HDMI ケーブル'])
    await r.user.clear(box)
    await r.user.type(box, 'ない語')
    expect(within(section()).getByText('当てはまる定義がありません')).toBeInTheDocument()
  })

  test('定義を種類で絞る（すべて・機器・ケーブル・アダプタ。押しているものに aria-pressed）。言葉と一緒に効く', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    const kinds = within(section()).getByRole('group', { name: '定義を種類で絞る' })
    expect(within(kinds).getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'true')
    await r.user.click(within(kinds).getByRole('button', { name: 'ケーブル' }))
    expect(within(kinds).getByRole('button', { name: 'ケーブル' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(kinds).getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'false')
    expect(rows().map((li) => within(li).getByRole('link').textContent)).toEqual(['HDMI ケーブル'])
    await r.user.click(within(kinds).getByRole('button', { name: '機器' }))
    await r.user.type(within(section()).getByRole('searchbox', { name: '定義を語で絞る' }), 'pc')
    expect(rows().map((li) => within(li).getByRole('link').textContent)).toEqual(['メーカー PC-1 パソコン'])
    await r.user.click(within(kinds).getByRole('button', { name: 'アダプタ' }))
    expect(within(section()).getByText('当てはまる定義がありません')).toBeInTheDocument()
  })

  test('題名を押すと、内容のモーダルを開く（?m=def:{id}。履歴に印が付く）', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await r.user.click(await within(section()).findByRole('link', { name: 'メーカー MON-27 モニター' }))
    expect(r.path()).toBe(`${ROUTE}?m=def:2`)
    expect(seen.state).toEqual({ cxModal: true })
  })

  test('「新しく登録する」は、登録のモーダルを開く（?m=def-new）', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    await r.user.click(within(section()).getByRole('button', { name: '新しく登録する' }))
    expect(r.path()).toBe(`${ROUTE}?m=def-new`)
    expect(seen.state).toEqual({ cxModal: true })
  })

  test('置くと、その定義で onPlace。終わったら「置きました」。絞り込みは残り、続けて置ける', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    await r.user.type(within(section()).getByRole('searchbox', { name: '定義を語で絞る' }), 'メーカー')
    await r.user.click(within(section()).getByRole('button', { name: 'メーカー MON-27 モニターを置く' }))
    expect(r.onPlace).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }))
    expect(await within(section()).findByRole('status')).toHaveTextContent('置きました：メーカー MON-27 モニター')
    expect(within(section()).getByRole('searchbox', { name: '定義を語で絞る' })).toHaveValue('メーカー')
    await r.user.click(within(section()).getByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
    expect(r.onPlace).toHaveBeenCalledTimes(2)
  })

  test('置けなかったときは、文（role="alert"）。「置きました」は出さない。ページの側で扱った誤り（closed）は、文を出さない', async () => {
    let next: Outcome = { ok: false, fields: {}, top: 'この場所の実物は 300 個までです', closed: false }
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) }, { onPlace: () => Promise.resolve(next) })
    await r.user.click(await within(section()).findByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
    expect(await within(section()).findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
    expect(within(section()).getByRole('status')).toHaveTextContent('')
    next = { ok: false, fields: {}, top: null, closed: true }
    await r.user.click(within(section()).getByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
    await waitFor(() => expect(within(section()).queryByRole('alert')).not.toBeInTheDocument())
  })

  test('置けない定義（配置図のケーブル）には、置くボタンを出さず、理由の文を出す', async () => {
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) }, { cannotPlace: (d) => (d.kind === 'cable' ? 'ケーブルは、部屋には置けません' : null) })
    const items = await within(section()).findAllByRole('listitem')
    expect(within(items[2]).queryByRole('button', { name: /を置く$/ })).not.toBeInTheDocument()
    expect(items[2]).toHaveTextContent('ケーブルは、部屋には置けません')
    expect(within(items[0]).getByRole('button', { name: 'メーカー PC-1 パソコンを置く' })).toBeInTheDocument()
    expect(items[0]).not.toHaveTextContent('部屋には置けません')
  })

  test('0 件なら、文と、「新しく登録する」「ほかの人の定義を探す」。押すと「探して取り込む」の節を開いて焦点を移す（節の見出しと同じ名前にしない）', async () => {
    const r = renderPanels({
      'GET /api/definitions': () => json({ definitions: [] }),
      'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }),
    })
    expect(await within(section()).findByText('まだ、定義がありません。新しく登録するか、ほかの人の定義を探して取り込んでください')).toBeInTheDocument()
    expect(within(section()).queryByRole('list')).not.toBeInTheDocument()
    expect(within(section()).getAllByRole('button', { name: '新しく登録する' })).toHaveLength(1)
    const toggle = screen.getByRole('button', { name: '探して取り込む', expanded: false })
    expect(within(section()).queryByRole('button', { name: '探して取り込む' })).not.toBeInTheDocument()
    await r.user.click(within(section()).getByRole('button', { name: 'ほかの人の定義を探す' }))
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveFocus()
    expect(screen.getByRole('searchbox', { name: '探す言葉' })).toBeInTheDocument()
  })

  test('取得に失敗したら、文と「やり直す」。押すと取り直す', async () => {
    let fail = true
    const r = renderPanels({
      'GET /api/definitions': () => {
        if (fail) throw new TypeError('network')
        return json({ definitions: [summaryOf()] })
      },
    })
    expect(await within(section()).findByText('サーバにつながりません')).toBeInTheDocument()
    fail = false
    await r.user.click(within(section()).getByRole('button', { name: 'やり直す' }))
    expect(await within(section()).findAllByRole('listitem')).toHaveLength(1)
  })

  test('応答の形が違えば「エラーが起きました」', async () => {
    renderPanels({ 'GET /api/definitions': () => json({ definitions: [{ id: 'x' }] }) })
    expect(await within(section()).findByText('エラーが起きました')).toBeInTheDocument()
  })

  test('知らせは 1 度だけ出す。作り直しても（場所や図を替えたときなど）、古い知らせを出さない', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    act(() => tellBehind('「メーカー X-1 USB ハブ」を消しました', ROUTE))
    expect(within(section()).getByRole('status')).toHaveTextContent('「メーカー X-1 USB ハブ」を消しました')
    r.unmount()
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    expect(within(section()).getByRole('status')).toHaveTextContent('')
  })

  test('別の道（ほかの場所・図）で出した知らせは、出さない', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    act(() => tellBehind('「メーカー X-1 USB ハブ」を消しました', '/places/9/diagrams/9'))
    expect(within(section()).getByRole('status')).toHaveTextContent('')
    expect(r.path()).toBe(ROUTE)
  })

  test('知らせを書いたときに出す所（「足す」の一覧）が無ければ、捨てる（後から「足す」を開いても、古い知らせを出さない）', async () => {
    // 例：「詳細」のタブのリンクから開いた定義を消した
    tellBehind('「メーカー X-1 USB ハブ」を消しました', ROUTE)
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    expect(within(section()).getByRole('status')).toHaveTextContent('')
  })

  test('定義のモーダルが閉じた後の知らせ（定義を消しました）を、ここに出す。次に置くと消える', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    act(() => tellBehind('「メーカー X-1 USB ハブ」を消しました', ROUTE))
    expect(within(section()).getByRole('status')).toHaveTextContent('「メーカー X-1 USB ハブ」を消しました')
    await r.user.click(within(section()).getByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
    expect(await within(section()).findByRole('status')).toHaveTextContent('置きました：メーカー PC-1 パソコン')
  })

  test('見出しのボタンで、節を開け閉めする（aria-expanded）。最初は「定義から置く」が開き、「探して取り込む」は閉じている', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    const toggle = within(section()).getByRole('button', { name: '定義から置く' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: '探して取り込む' })).toHaveAttribute('aria-expanded', 'false')
    await r.user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(section()).queryByRole('searchbox', { name: '定義を語で絞る' })).not.toBeInTheDocument()
    // 探すの節は、開くまで問い合わせない
    expect(r.calls.map((c) => c.key)).toEqual(['GET /api/definitions'])
  })
})

// 結線図の「足す」から置く（本物の useDiagramActions）。区切り 5〜8 の AddItemDialog の確かめを移した
describe('結線図の「足す」の「定義から置く」', () => {
  const added = {
    item: itemOf({ id: 9, definition_id: 2 }),
    definition: graphDefinitionOf({ id: 2, model: 'MON-27', name: 'モニター', ports: [] }),
  }
  function renderTab(handlers: Parameters<typeof stubApi>[0]) {
    const calls = stubApi(handlers)
    const r = renderWithActions(graphOf(), (actions) => (
      <DiagramAddTab graph={graphOf()} off={[]} actions={actions} position={() => ({ x: 120, y: -40 })} putOn={async () => ({ ok: true })} />
    ))
    return { ...r, calls }
  }

  test('置く → 定義の id、名前 null、整数の位置（見えている所の真ん中）、開いている図を送る。終わったら取り直し、「置きました」', async () => {
    const r = renderTab({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => json(added, 201),
    })
    await r.user.click(await screen.findByRole('button', { name: 'メーカー MON-27 モニターを置く' }))
    expect(await within(section()).findByRole('status')).toHaveTextContent('置きました：メーカー MON-27 モニター')
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toEqual({
      diagram_id: 1,
      definition_id: 2,
      name: null,
      x: 120,
      y: -40,
      cable_length_cm: null,
    })
    expect(r.refresh).toHaveBeenCalledTimes(1)
  })

  test('409 TOO_MANY → 「この場所の実物は 300 個までです」', async () => {
    const r = renderTab({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(409, 'TOO_MANY'),
    })
    await r.user.click(await screen.findByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
    expect(await within(section()).findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
    expect(within(section()).getByRole('status')).toHaveTextContent('')
  })

  test('欄の誤り（422。cable_length_cm、name など）も、節の中の文に出す', async () => {
    const r = renderTab({
      'GET /api/definitions': () => json({ definitions: mine }),
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { cable_length_cm: '長さの誤り', name: '名前は 100 文字までです' }),
    })
    await r.user.click(await screen.findByRole('button', { name: 'メーカー PC-1 パソコンを置く' }))
    const alert = await within(section()).findByRole('alert')
    expect(alert).toHaveTextContent('長さの誤り')
    expect(alert).toHaveTextContent('名前は 100 文字までです')
  })

  test('ケーブルの定義も、結線図には置ける（置くボタンがある）', async () => {
    renderTab({ 'GET /api/definitions': () => json({ definitions: mine }) })
    expect(await screen.findByRole('button', { name: 'HDMI ケーブルを置く' })).toBeInTheDocument()
  })
})
