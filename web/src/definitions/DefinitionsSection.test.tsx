import { act, screen, within } from '@testing-library/react'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { afterEach, describe, expect, test } from 'vitest'
import { json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { renderWithProviders } from '../test/render'
import { tellBehind } from './behindNotice'
import DefinitionsModal from './DefinitionsModal'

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

// 「定義」のモーダル（?m=defs）を描く。探すの問い合わせは、空の答え
function renderPanels(handlers: Parameters<typeof stubApi>[0]) {
  const calls = stubApi({ 'GET /api/catalog?page=1': () => json({ definitions: [], page: 1, has_more: false }), ...handlers })
  const r = renderWithProviders(
    <>
      <DefinitionsModal />
      <StateProbe />
    </>,
    { route: `${ROUTE}?m=defs`, me: signedIn, root: true },
  )
  return { ...r, calls }
}

const section = () => screen.getByRole('region', { name: '自分の定義' })
const rows = () => within(within(section()).getByRole('list', { name: '自分の定義' })).getAllByRole('listitem')

afterEach(() => tellBehind(null))

describe('「定義」のモーダルの、自分の定義の一覧', () => {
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

  test('1 個ずつ 1 行。種類のアイコン、題名（押すと内容のモーダル）、ポートの数、直した日。置くボタンは無い（置くのは一覧の上の入力から）。焦点は閉じるボタン', async () => {
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    const items = await within(section()).findAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(screen.getByRole('button', { name: '閉じる' })).toHaveFocus()
    expect(within(section()).queryByRole('button', { name: /を置く$/ })).not.toBeInTheDocument()
    expect(within(items[0]).getByRole('img', { name: '機器' })).toBeInTheDocument()
    expect(within(items[0]).getByRole('link', { name: 'メーカー PC-1 パソコン' })).toHaveAttribute('href', `${ROUTE}?m=def:1`)
    expect(within(items[0]).getByRole('link', { name: 'メーカー PC-1 パソコン' })).toHaveAttribute('title', 'メーカー PC-1 パソコン')
    expect(items[0]).toHaveTextContent('ポート 4')
    expect(items[0]).toHaveTextContent('2026/01/01')
    expect(within(items[2]).getByRole('img', { name: 'ケーブル' })).toBeInTheDocument()
    expect(items[2]).toHaveTextContent('2026/03/04')
    expect(within(items[3]).getByRole('img', { name: 'アダプタ' })).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: '新しく登録する' })).toBeInTheDocument()
    // 題名のリンクには、行のメタ（ポートの数・日付）を説明に結び付ける（同じ題名の行を見分けるため）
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

  test('題名を押すと、内容のモーダルを、このモーダルの上に積んで開く（?m=def:{id}。履歴を足し、積んだ印が付く）', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await r.user.click(await within(section()).findByRole('link', { name: 'メーカー MON-27 モニター' }))
    expect(r.path()).toBe(`${ROUTE}?m=def:2`)
    expect(seen.state).toEqual({ cxModal: true, cxStacked: true })
  })

  test('「新しく登録する」は、登録のモーダルを、このモーダルの上に積んで開く（?m=def-new。置く先は渡さない）', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    await r.user.click(within(section()).getByRole('button', { name: '新しく登録する' }))
    expect(r.path()).toBe(`${ROUTE}?m=def-new`)
    expect(seen.state).toEqual({ cxModal: true, cxStacked: true })
  })

  test('「更新があります」も、積んで開く（?m=def-merge）', async () => {
    const updated = summaryOf({ id: 7, maker: '', model: '', name: 'ハブ A', source: { id: 70, version: 1, latest_version: 2, has_update: true, generic: false } })
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: [updated] }) })
    await r.user.click(await within(section()).findByRole('link', { name: 'ハブ Aに更新があります。差分を確かめる' }))
    expect(r.path()).toBe(`${ROUTE}?m=def-merge:7&other=70`)
    expect(seen.state).toEqual({ cxModal: true, cxStacked: true })
  })

  test('0 件なら、文と、「新しく登録する」「ほかの人の定義を探す」。押すと「探して取り込む」の「探す言葉」へ焦点を移す（見出しと同じ名前にしない）', async () => {
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: [] }) })
    expect(await within(section()).findByText('まだ、定義がありません。新しく登録するか、ほかの人の定義を探して取り込んでください')).toBeInTheDocument()
    expect(within(section()).queryByRole('list')).not.toBeInTheDocument()
    expect(within(section()).getAllByRole('button', { name: '新しく登録する' })).toHaveLength(1)
    expect(within(section()).queryByRole('button', { name: '探して取り込む' })).not.toBeInTheDocument()
    await r.user.click(within(section()).getByRole('button', { name: 'ほかの人の定義を探す' }))
    const catalog = screen.getByRole('region', { name: '探して取り込む' })
    expect(within(catalog).getByRole('searchbox', { name: '探す言葉' })).toHaveFocus()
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
    expect(r.path()).toBe(`${ROUTE}?m=defs`)
  })

  test('積んだ定義のモーダルから戻る前に書いた知らせ（定義を消しました）は、戻った（作られた）ときに出す。閉じると消える', async () => {
    tellBehind('「メーカー X-1 USB ハブ」を消しました', ROUTE)
    const r = renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    expect(within(section()).getByRole('status')).toHaveTextContent('「メーカー X-1 USB ハブ」を消しました')
    r.unmount()
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    await within(section()).findAllByRole('listitem')
    expect(within(section()).getByRole('status')).toHaveTextContent('')
  })

  test('モーダルの名前は「定義」。中は、見出し（h3。モーダルの見出しの下）で 2 つ：「自分の定義」「探して取り込む」（この順。開け閉めは無い）', async () => {
    renderPanels({ 'GET /api/definitions': () => json({ definitions: mine }) })
    const dialog = await screen.findByRole('dialog', { name: '定義' })
    await within(section()).findAllByRole('listitem')
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['自分の定義', '探して取り込む'])
    expect(within(dialog).getAllByRole('region').map((r) => r.getAttribute('aria-labelledby') && document.getElementById(r.getAttribute('aria-labelledby')!)?.textContent)).toEqual([
      '自分の定義',
      '探して取り込む',
    ])
    expect(within(dialog).queryByRole('button', { expanded: false })).not.toBeInTheDocument()
  })
})
