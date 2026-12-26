import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { definitionKeys } from '../../definitions/api'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { PlanHarness } from '../../test/plan'
import { graphOf, roomOf } from '../../test/places'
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
      outcome = await r.actions().createFromDefinition(7)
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
      await r.actions().createFromDefinition(7)
    })
    expect(r.client.getQueryState(definitionKeys.mine())?.isInvalidated).toBe(false)
  })
})
