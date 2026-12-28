import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { definitionKeys } from '../../definitions/api'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { PlanHarness } from '../../test/plan'
import { graphDefinitionOf, graphOf, itemOf, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import type { Outcome } from '../outcome'
import type { PlanActions } from './usePlanActions'

// 書斎（部屋 4）を開いた配置図の操作
function renderActions(handlers: Parameters<typeof stubApi>[0]) {
  const calls = stubApi({ 'GET /api/places/1/graph': () => json(graphOf({ rooms: [roomOf({ id: 4 })] })), ...handlers })
  const ref: { current: PlanActions | null } = { current: null }
  const r = renderWithProviders(
    <PlanHarness roomId={4}>
      {({ actions }) => {
        ref.current = actions
        return <p>配置図</p>
      }}
    </PlanHarness>,
    { route: '/places/1/plan/4', me: signedIn },
  )
  return { ...r, calls, actions: () => ref.current! }
}

describe('usePlanActions の「定義から置く」', () => {
  test('422 の欄が definition_id（別のタブで定義が消されていた）なら、欄の文を返し、自分の定義の一覧を取り直す', async () => {
    const r = renderActions({
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { definition_id: 'その定義は見つかりません' }),
    })
    await screen.findByText('配置図')
    r.client.setQueryData(definitionKeys.mine(), [])
    let outcome: Outcome | null = null
    await act(async () => {
      outcome = await r.actions().createFromDefinition({ definition_id: 7 })
    })
    expect(outcome).toMatchObject({ ok: false, fields: { definition_id: 'その定義は見つかりません' } })
    await waitFor(() => expect(r.client.getQueryState(definitionKeys.mine())?.isInvalidated).toBe(true))
  })

  test('ほかの欄の 422 では、自分の定義の一覧を取り直さない', async () => {
    const r = renderActions({
      'POST /api/places/1/items': () => failure(422, 'VALIDATION', { name: '名前は 100 文字までです' }),
    })
    await screen.findByText('配置図')
    r.client.setQueryData(definitionKeys.mine(), [])
    await act(async () => {
      await r.actions().createFromDefinition({ definition_id: 7 })
    })
    expect(r.client.getQueryState(definitionKeys.mine())?.isInvalidated).toBe(false)
  })
})

describe('usePlanActions の、候補から足す（createFromDefinition の select が偽）', () => {
  test('catalog_definition_id を、そのまま送る。select が偽なら、作った実物を選ばない（placed に入れない）', async () => {
    const r = renderActions({
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 9, definition_id: 3 }), definition: graphDefinitionOf({ id: 3 }) }, 201),
    })
    await screen.findByText('配置図')
    let outcome: Outcome | null = null
    await act(async () => {
      outcome = await r.actions().createFromDefinition({ catalog_definition_id: 5 }, false)
    })
    expect(outcome).toEqual({ ok: true })
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).toMatchObject({ catalog_definition_id: 5 })
    expect(r.calls.find((c) => c.key === 'POST /api/places/1/items')?.body).not.toHaveProperty('definition_id')
    expect(r.actions().placed).toBeNull()
  })

  test('select を省くと、これまでどおり、作った実物を選ぶ（placed に入る）', async () => {
    const r = renderActions({
      'POST /api/places/1/items': () => json({ item: itemOf({ id: 9, definition_id: 3 }), definition: graphDefinitionOf({ id: 3 }) }, 201),
    })
    await screen.findByText('配置図')
    await act(async () => {
      await r.actions().createFromDefinition({ definition_id: 3 })
    })
    expect(r.actions().placed).toEqual({ type: 'item', id: 9 })
  })
})
