import { act, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { noteResponse } from '../../api/offline'
import { json, signedIn, stubApi } from '../../test/definitions'
import { graphOf, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import PlanPage from './PlanPage'

beforeAll(() => {
  // jsdom には ResizeObserver が無い（配置図の React Flow が、箱の大きさを測るのに使う）
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

const AT = '2026-12-27T01:02:03.000Z'
const cachedJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'X-Connections-Cached-At': AT } })

const renderAt = (route: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/places/:id/plan" element={<PlanPage />} />
      <Route path="/places/:id/plan/:roomId" element={<PlanPage />} />
    </Routes>,
    { route, me: signedIn },
  )

const twoRooms = () => graphOf({ rooms: [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間', width_cm: 500, depth_cm: 350 })] })
const sidePanel = () => screen.getByRole('complementary', { name: 'パネル' })

describe('PlanPage（通信がないとき）', () => {
  afterEach(() => {
    act(() => noteResponse(null))
    localStorage.clear()
  })

  test('控えの内容を、読み取り専用で出す。一覧に入力が無く、帯の部屋のメニューに「部屋を管理…」が無い。場所を選ぶボタンはある', async () => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => cachedJson(twoRooms()) })
    const r = renderAt('/places/1/plan/4')
    expect(await screen.findByRole('region', { name: '配置図' })).toBeInTheDocument()
    await waitFor(() => expect(within(sidePanel()).queryByRole('combobox', { name: '足す' })).not.toBeInTheDocument())
    expect(within(sidePanel()).queryByRole('button', { name: '家具を足す' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '自宅' })).toHaveAttribute('aria-haspopup', 'dialog')
    await r.user.click(screen.getByRole('button', { name: /^部屋を選ぶ/ }))
    expect(within(screen.getByRole('list', { name: '部屋を選ぶ' })).getAllByRole('link')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: '部屋を管理…' })).not.toBeInTheDocument()
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
  })

  test('部屋が 0 の場所：「部屋を作る」を出さず、「部屋は、まだありません」だけ。部屋のメニュー自体を出さない', async () => {
    stubApi({ 'GET /api/places/1/graph': () => cachedJson(graphOf()) })
    renderAt('/places/1/plan')
    expect(await screen.findByText('部屋は、まだありません')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '部屋を作る' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^部屋を選ぶ/ })).not.toBeInTheDocument()
  })

  test('開いたことのない場所（控えにも無い）：「通信がないため、表示できません」と「やり直す」', async () => {
    let online = false
    stubApi({
      'GET /api/places/1/graph': () => {
        if (online) return json(twoRooms())
        throw new TypeError('Failed to fetch')
      },
    })
    const r = renderAt('/places/1/plan/4')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('通信がないため、表示できません')
    online = true
    await r.user.click(within(alert).getByRole('button', { name: 'やり直す' }))
    expect(await screen.findByRole('region', { name: '配置図' })).toBeInTheDocument()
    expect(within(sidePanel()).getByRole('combobox', { name: '足す' })).toBeInTheDocument()
  })
})
