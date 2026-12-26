import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { json, signedIn, stubApi } from '../../test/definitions'
import { PlanHarness } from '../../test/plan'
import { cableDefinition, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { Graph } from '../types'
import UnplacedList from './UnplacedList'

// 書斎（部屋 4）は 401 × 301（真ん中は (201, 151) に丸める）。居間（部屋 5）にモニターがある。ケーブルは置けない
function graph(): Graph {
  return graphOf({
    rooms: [roomOf({ id: 4, width_cm: 401, depth_cm: 301 }), roomOf({ id: 5, name: '居間' })],
    definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
    items: [
      itemOf({ id: 1, name: 'PC' }),
      itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 5, plan_x_cm: 50, plan_y_cm: 50, rotation: 90, height_cm: 70 }),
      itemOf({ id: 3, definition_id: 3 }),
    ],
  })
}

const renderList = (route = '/places/1/plan/4') =>
  renderWithProviders(
    <PlanHarness roomId={4}>{({ plan, actions }) => <UnplacedList placeId={1} candidates={plan.unplaced} actions={actions} />}</PlanHarness>,
    { route, me: signedIn },
  )

describe('UnplacedList', () => {
  test('置いていない実物と、ほかの部屋の実物が、見分けられる文で出る。ケーブルは出ない', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graph()) })
    renderList()
    const list = await screen.findByRole('list', { name: '置けるもの' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual(['PC置いていません置く', 'モニター居間に置いてあります居間から移す'])
    expect(within(rows[1]).getByRole('button', { name: 'モニターを居間から移す' })).toHaveAccessibleDescription('モニター')
    // 名前には相手を入れる（同じ一覧に、同じ名前のボタンが並ばないように）。見える文字は「置く」「（部屋）から移す」のまま
    const names = within(list).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['PCを置く', 'モニターを居間から移す'])
    expect(new Set(names).size).toBe(names.length)
    expect(within(rows[0]).getByRole('button', { name: 'PCを置く' })).toHaveTextContent('置く')
    expect(screen.queryByText(/HDMI ケーブル/)).not.toBeInTheDocument()
  })

  test('「置く」→ 部屋の真ん中に、向き 0、高さなしで置く', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'PUT /api/items/1/placement': () => json({ item: itemOf({ id: 1, name: 'PC', room_id: 4, plan_x_cm: 201, plan_y_cm: 151 }) }),
    })
    const r = renderList()
    await r.user.click(await screen.findByRole('button', { name: 'PCを置く' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/items/1/placement')).toBe(true))
    expect(calls.find((c) => c.key === 'PUT /api/items/1/placement')?.body).toEqual({ room_id: 4, x_cm: 201, y_cm: 151, rotation: 0, height_cm: null })
  })

  test('「居間から移す」→ この部屋の真ん中に、向き 0、高さなしで置く', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'PUT /api/items/2/placement': () => json({ item: itemOf({ id: 2, definition_id: 2, room_id: 4, plan_x_cm: 201, plan_y_cm: 151 }) }),
    })
    const r = renderList()
    await r.user.click(await screen.findByRole('button', { name: 'モニターを居間から移す' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/items/2/placement')).toBe(true))
    expect(calls.find((c) => c.key === 'PUT /api/items/2/placement')?.body).toEqual({ room_id: 4, x_cm: 201, y_cm: 151, rotation: 0, height_cm: null })
  })

  test('全部置いてあれば「置けるものは、ありません」と、結線図へのリンク', async () => {
    const g = graph()
    g.items = [itemOf({ id: 1, room_id: 4, plan_x_cm: 10, plan_y_cm: 10 }), itemOf({ id: 3, definition_id: 3 })]
    stubApi({ 'GET /api/places/1/graph': () => json(g) })
    renderList()
    expect(await screen.findByText('置けるものは、ありません')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '結線図で実物を足す' })).toHaveAttribute('href', '/places/1')
  })

  test('種類で絞っているとき、「結線図で実物を足す」は ?only= を引き継ぐ', async () => {
    const g = graph()
    g.items = [itemOf({ id: 1, room_id: 4, plan_x_cm: 10, plan_y_cm: 10 }), itemOf({ id: 3, definition_id: 3 })]
    stubApi({ 'GET /api/places/1/graph': () => json(g) })
    renderList('/places/1/plan/4?only=usb')
    expect(await screen.findByRole('link', { name: '結線図で実物を足す' })).toHaveAttribute('href', '/places/1?only=usb')
  })
})
