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

// 図の上の定義のモーダルと、左のパネルの「足す」を、通しで確かめる
describe('「足す」と定義のモーダル（通し）', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  test('パネルの書きかけ（絞り込みの言葉）は、定義のモーダルを開いて閉じても残る。閉じると、図に戻り、焦点は開いたリンクへ', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })] })),
      'GET /api/places': () => json({ places: [placeOf({ id: 1 })] }),
      'GET /api/definitions': () => json({ definitions: [summaryOf({ id: 1 }), summaryOf({ id: 2, name: 'ほかのハブ' })] }),
      'GET /api/definitions/1': () => json({ definition: detailOf({ id: 1 }) }),
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1', me: signedIn, root: true })
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const section = await screen.findByRole('region', { name: '定義から置く' })
    await r.user.type(within(section).getByRole('searchbox', { name: '定義を語で絞る' }), 'USB')
    const link = await within(section).findByRole('link', { name: 'メーカー X-1 USB ハブ' })
    await r.user.click(link)
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    expect(r.path()).toBe('/places/1/diagrams/1?m=def:1')
    await r.user.click(within(dialog).getByRole('button', { name: '閉じる' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(r.path()).toBe('/places/1/diagrams/1')
    const again = screen.getByRole('region', { name: '定義から置く' })
    expect(within(again).getByRole('searchbox', { name: '定義を語で絞る' })).toHaveValue('USB')
    expect(within(again).getAllByRole('listitem')).toHaveLength(1)
    await waitFor(() => expect(within(again).getByRole('link', { name: 'メーカー X-1 USB ハブ' })).toHaveFocus())
  })

  test('定義を直して保存すると、「足す」の一覧の題名と、図の箱の題名が新しくなる（一覧と図を取り直す）', async () => {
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
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1', me: signedIn, root: true })
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const section = await screen.findByRole('region', { name: '定義から置く' })
    await r.user.click(await within(section).findByRole('link', { name: 'メーカー X-1 USB ハブ' }))
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
    await r.user.click(within(dialog).getByRole('link', { name: '変更する' }))
    const name = await screen.findByLabelText('製品名')
    await r.user.clear(name)
    await r.user.type(name, '新しい名前')
    const graphsBefore = calls.filter((c) => c.key === 'GET /api/places/1/graph').length
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 新しい名前' })).toBeInTheDocument()
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/places/1/graph').length).toBeGreaterThan(graphsBefore))
    expect(await within(section).findByRole('link', { name: 'メーカー X-1 新しい名前' })).toBeInTheDocument()
    expect(await screen.findByText(/にせものの図：.*新しい名前/)).toBeInTheDocument()
  })

  test('定義を消すと、モーダルが閉じ（#root の inert が外れ）てから、「足す」の知らせに文が入る（読み上げられるように）', async () => {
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
    })
    const r = renderWithProviders(<AppRoutes />, { route: '/places/1/diagrams/1', me: signedIn, root: true })
    await r.user.click(await screen.findByRole('tab', { name: '足す' }))
    const section = await screen.findByRole('region', { name: '定義から置く' })
    const status = within(section).getByRole('status')
    // 知らせに文が入ったときの、#root の inert を記録する
    const seen: boolean[] = []
    const observer = new MutationObserver(() => {
      if (status.textContent !== '') seen.push(document.getElementById('root')!.hasAttribute('inert'))
    })
    observer.observe(status, { childList: true, characterData: true, subtree: true })
    await r.user.click(await within(section).findByRole('link', { name: 'メーカー X-1 消す機器' }))
    const dialog = await screen.findByRole('dialog', { name: 'メーカー X-1 消す機器' })
    await r.user.click(within(dialog).getByRole('button', { name: '定義を消す' }))
    await r.user.click(within(dialog).getByRole('button', { name: '削除を確定する' }))
    await waitFor(() => expect(status).toHaveTextContent('「メーカー X-1 消す機器」を消しました'))
    observer.disconnect()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((inert) => !inert)).toBe(true)
  })
})
