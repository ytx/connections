import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { detailOf, json, signedIn, stubApi, summaryOf } from '../test/definitions'
import { graphOf, placeOf, roomOf } from '../test/places'
import { renderWithProviders } from '../test/render'
import type { DiagramProps } from '../places/diagram/Diagram'
import { AppRoutes } from './routes'

// jsdom では React Flow の大きさを測れないので、結線図はにせものに替える（箱の題名を並べる）
vi.mock('../places/diagram/Diagram', () => ({
  default: ({ boxes }: DiagramProps) => <p>{`にせものの図：${boxes.map((b) => b.title).join('、')}`}</p>,
}))

// メニューの「定義」のモーダルと、その上に積む定義のモーダルを、通しで確かめる
describe('「定義」のモーダルと定義のモーダル（通し）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  const catalog = () => json({ definitions: [], page: 1, has_more: false })
  // 「定義」のモーダル（中身が出るまで待つ。定義のモーダルの読み込みの枠も「定義」という名前なので、中の節で見分ける）
  async function defsDialog() {
    const region = await screen.findByRole('region', { name: '自分の定義' })
    return region.closest<HTMLElement>('[role="dialog"]')!
  }
  // メニュー（☰）の「定義」を開く
  async function openDefs(r: ReturnType<typeof renderWithProviders>) {
    await r.user.click(await screen.findByRole('button', { name: 'メニュー' }))
    await r.user.click(screen.getByRole('menuitem', { name: '定義' }))
    return defsDialog()
  }

  test('行の題名から定義のモーダルを開き、閉じると「定義」のモーダルへ戻る（絞り込みの言葉と種類は残る）。もう一度閉じると、図に戻る', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })] })),
      'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1 }), summaryOf({ id: 2, name: 'ほかのハブ' })] }),
      'GET /api/definitions/1': () => json({ definition: detailOf({ id: 1 }) }),
      'GET /api/catalog?page=1': catalog,
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1', me: signedIn, root: true })
    const defs = await openDefs(r)
    expect(r.path()).toBe('/places/1/diagrams/1?m=defs')
    const section = within(defs).getByRole('region', { name: '自分の定義' })
    await r.user.type(await within(section).findByRole('searchbox', { name: '定義を語で絞る' }), 'USB')
    await r.user.click(within(section).getByRole('button', { name: '機器' }))
    await r.user.click(await within(section).findByRole('link', { name: 'メーカー X-1 USB ハブ' }))
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    expect(r.path()).toBe('/places/1/diagrams/1?m=def:1')
    await r.user.click(within(dialog).getByRole('button', { name: '閉じる' }))
    const back = await defsDialog()
    expect(r.path()).toBe('/places/1/diagrams/1?m=defs')
    const again = within(back).getByRole('region', { name: '自分の定義' })
    expect(within(again).getByRole('searchbox', { name: '定義を語で絞る' })).toHaveValue('USB')
    expect(within(again).getByRole('button', { name: '機器' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(again).getAllByRole('listitem')).toHaveLength(1)
    await r.user.click(within(back).getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1/diagrams/1')
    // メニューから開き直すと、絞り込みは、はじめから
    const fresh = await openDefs(r)
    expect(await within(within(fresh).getByRole('region', { name: '自分の定義' })).findByRole('searchbox', { name: '定義を語で絞る' })).toHaveValue('')
  })

  test('定義を直して保存し、閉じると、「定義」のモーダルの一覧の題名と、図の箱の題名が新しくなる（一覧と図を取り直す）', async () => {
    let saved = false
    const calls = stubApi({
      'GET /api/places/1/graph': () =>
        json(graphOf({ rooms: [roomOf({ id: 4 })], definitions: graphOf().definitions.map((d) => (d.id === 1 && saved ? { ...d, name: '新しい名前' } : d)) })),
      'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1, name: saved ? '新しい名前' : 'USB ハブ' })] }),
      'GET /api/definitions/1': () => json({ definition: detailOf({ id: 1, name: saved ? '新しい名前' : 'USB ハブ' }) }),
      'PUT /api/definitions/1': () => {
        saved = true
        return json({ definition: detailOf({ id: 1, version: 4, name: '新しい名前' }) })
      },
      'GET /api/catalog?page=1': catalog,
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1', me: signedIn, root: true })
    const defs = await openDefs(r)
    await r.user.click(await within(defs).findByRole('link', { name: 'メーカー X-1 USB ハブ' }))
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    await r.user.click(within(dialog).getByRole('link', { name: '変更する' }))
    const name = await screen.findByLabelText('製品名')
    await r.user.clear(name)
    await r.user.type(name, '新しい名前')
    const graphsBefore = calls.filter((c) => c.key === 'GET /api/places/1/graph').length
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    const shown = await screen.findByRole('dialog', { name: 'メーカー X-1 新しい名前' })
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph').length).toBeGreaterThan(graphsBefore))
    expect(await screen.findByText(/にせものの図：.*新しい名前/)).toBeInTheDocument()
    // 内容 → 変更 → 内容と移っても、閉じると「定義」のモーダルへ戻る
    await r.user.click(within(shown).getByRole('button', { name: '閉じる' }))
    const back = await defsDialog()
    expect(await within(back).findByRole('link', { name: 'メーカー X-1 新しい名前' })).toBeInTheDocument()
  })

  test('定義を消すと、「定義」のモーダルへ戻り、その中の知らせに文が入る（モーダルの中なので、読み上げられる）', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })] })),
      'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
      'GET /api/definitions': () => json({ definitions: gone ? [] : [summaryOf({ id: 5, name: '消す機器' })] }),
      'GET /api/definitions/5': () => json({ definition: detailOf({ id: 5, name: '消す機器' }) }),
      'DELETE /api/definitions/5': () => {
        gone = true
        return json({ ok: true })
      },
      'GET /api/catalog?page=1': catalog,
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1', me: signedIn, root: true })
    const defs = await openDefs(r)
    await r.user.click(await within(defs).findByRole('link', { name: 'メーカー X-1 消す機器' }))
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 消す機器' })
    await r.user.click(within(dialog).getByRole('button', { name: '定義を消す' }))
    await r.user.click(within(dialog).getByRole('button', { name: '削除を確定する' }))
    const back = await defsDialog()
    const section = within(back).getByRole('region', { name: '自分の定義' })
    await waitFor(() => expect(within(section).getByRole('status')).toHaveTextContent('「メーカー X-1 消す機器」を消しました'))
    expect(r.path()).toBe('/places/1/diagrams/1?m=defs')
    // 知らせはモーダルの中（#root の外）にある
    expect(document.getElementById('root')!.contains(within(section).getByRole('status'))).toBe(false)
    expect(await within(section).findByText(/まだ、定義がありません/)).toBeInTheDocument()
  })

  test('「詳細」のリンクなど、「定義」のモーダルから開いたのでない定義を消しても、後で開いた「定義」のモーダルに知らせは出ない', async () => {
    let gone = false
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })] })),
      'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
      'GET /api/definitions': () => json({ definitions: gone ? [] : [summaryOf({ id: 5, name: '消す機器' })] }),
      'GET /api/definitions/5': () => json({ definition: detailOf({ id: 5, name: '消す機器' }) }),
      'DELETE /api/definitions/5': () => {
        gone = true
        return json({ ok: true })
      },
      'GET /api/catalog?page=1': catalog,
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1?m=def:5', me: signedIn, root: true })
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 消す機器' })
    await r.user.click(within(dialog).getByRole('button', { name: '定義を消す' }))
    await r.user.click(within(dialog).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const defs = await openDefs(r)
    const section = within(defs).getByRole('region', { name: '自分の定義' })
    expect(await within(section).findByText(/まだ、定義がありません/)).toBeInTheDocument()
    expect(within(section).getByRole('status')).toHaveTextContent('')
  })
})
