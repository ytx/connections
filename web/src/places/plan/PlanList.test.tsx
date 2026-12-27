import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { cableDefinition, connectionOf, furnitureOf, graphDefinitionOf, graphOf, itemOf, monitorDefinition, roomOf } from '../../test/places'
import { expectUniqueNames } from '../../test/names'
import PlanList from './PlanList'
import { toPlan } from './planModel'

const rows = (name: string) =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((li) => li.textContent)

describe('PlanList', () => {
  test('置いてあるもの、ケーブル、別の部屋へ の 3 つの見出しと、行の文', () => {
    const graph = graphOf({
      rooms: [roomOf({ id: 1 }), roomOf({ id: 2, name: '居間' })],
      furniture: [furnitureOf({ id: 1, x_cm: 50, y_cm: 50, width_cm: 120, depth_cm: 60 })],
      definitions: [graphDefinitionOf(), monitorDefinition(), cableDefinition()],
      items: [
        itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 120, plan_y_cm: 80, height_cm: 72.5 }),
        itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 1, plan_x_cm: 300, plan_y_cm: 200, rotation: 90 }),
        itemOf({ id: 3, definition_id: 3 }),
      ],
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 3, port_id: 31 } }),
        connectionOf({ id: 2, a: { item_id: 3, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
        connectionOf({ id: 3, a: { item_id: 1, port_id: 12 }, b: { item_id: 2, port_id: 22 } }),
      ],
    })
    render(<PlanList plan={toPlan(graph, 1)} />)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['置いてあるもの', 'ケーブル', '別の部屋へ'])
    expect(rows('置いてあるもの')).toEqual([
      'PC：左から 120 cm、奥から 80 cm、0 度、床から 72.5 cm、机の上',
      'モニター：左から 300 cm、奥から 200 cm、90 度、高さの指定なし、床',
    ])
    // PC とモニターの距離は √(180² + 120²) = 216.3。ケーブルは 150 cm
    expect(rows('ケーブル')).toEqual([
      'PC — モニター：HDMI ケーブル（150 cm）、直線 216.3 cm。⚠ 足りないかもしれません',
      'PC — モニター：ケーブルをはさまない、直線 216.3 cm',
    ])
    expect(screen.queryByRole('list', { name: '別の部屋へ' })).not.toBeInTheDocument()
    expect(screen.getByText('ありません')).toBeInTheDocument()
  })

  test('別の部屋へ：相手の部屋の名前、置いていなければ「置いていません」。長さの分からないケーブル', () => {
    const graph = graphOf({
      rooms: [roomOf({ id: 1 }), roomOf({ id: 2, name: '居間' })],
      definitions: [graphDefinitionOf(), monitorDefinition(), { ...cableDefinition(), cable_length_cm: null }],
      items: [
        itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 0, plan_y_cm: 0 }),
        itemOf({ id: 2, definition_id: 2, name: 'モニター', room_id: 2, plan_x_cm: 10, plan_y_cm: 10 }),
        itemOf({ id: 3, name: '予備', room_id: 1, plan_x_cm: 400, plan_y_cm: 0 }),
        itemOf({ id: 4, definition_id: 2, name: '古いモニター' }),
        itemOf({ id: 5, definition_id: 3 }),
      ],
      connections: [
        connectionOf({ id: 1, a: { item_id: 1, port_id: 11 }, b: { item_id: 5, port_id: 31 } }),
        connectionOf({ id: 2, a: { item_id: 5, port_id: 32 }, b: { item_id: 2, port_id: 21 } }),
        connectionOf({ id: 3, a: { item_id: 3, port_id: 12 }, b: { item_id: 4, port_id: 22 } }),
        connectionOf({ id: 4, a: { item_id: 3, port_id: 11 }, b: { item_id: 1, port_id: 12 } }),
      ],
    })
    render(<PlanList plan={toPlan(graph, 1)} />)
    expect(rows('ケーブル')).toEqual(['予備 — PC：ケーブルをはさまない、直線 4 m'])
    expect(rows('別の部屋へ')).toEqual(['PC — モニター（居間）：HDMI ケーブル', '予備 — 古いモニター（置いていません）：ケーブルをはさまない'])
  })

  test('ケーブルが無いときは「ありません」', () => {
    const graph = graphOf({ rooms: [roomOf()], items: [itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 0, plan_y_cm: 0 })], definitions: [graphDefinitionOf()] })
    render(<PlanList plan={toPlan(graph, 1)} />)
    expect(screen.getAllByText('ありません')).toHaveLength(2)
  })

  test('何も置いていない部屋では「まだ何も置いていません」', () => {
    render(<PlanList plan={toPlan(graphOf({ rooms: [roomOf()] }), 1)} />)
    expect(screen.getByText('まだ何も置いていません')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  test('見出しの順は、置いてあるもの（実物）→ ケーブル → 別の部屋へ', () => {
    const graph = graphOf({ rooms: [roomOf()], items: [itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 0, plan_y_cm: 0 })], definitions: [graphDefinitionOf()] })
    render(<PlanList plan={toPlan(graph, 1)} onSelect={() => {}} />)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['置いてあるもの', 'ケーブル', '別の部屋へ'])
  })

  test('onSelect を渡すと、置いてあるものの行の名前がボタン（説明は位置の文。「選ぶ」の矢印は無い）。押すと、その実物を伝える', async () => {
    const graph = graphOf({
      rooms: [roomOf({ id: 1 })],
      items: [itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 120, plan_y_cm: 80 })],
    })
    const onSelect = vi.fn()
    render(<PlanList plan={toPlan(graph, 1)} onSelect={onSelect} />)
    const list = screen.getByRole('list', { name: '置いてあるもの' })
    expect(within(list).queryByRole('button', { name: /を選ぶ$/ })).not.toBeInTheDocument()
    const button = within(list).getByRole('button', { name: 'PC' })
    expect(button).toHaveAccessibleDescription('左から 120 cm、奥から 80 cm、0 度、高さの指定なし、床')
    // 長い名前は「…」で切るので、title に全文
    expect(button).toHaveAttribute('title', 'PC')
    expect(button).not.toHaveAttribute('aria-current')
    await userEvent.click(button)
    expect(onSelect).toHaveBeenCalledWith({ type: 'item', id: 1 })
  })

  test('選んでいる実物の行に aria-current="true"', () => {
    const graph = graphOf({
      rooms: [roomOf({ id: 1 })],
      items: [itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 120, plan_y_cm: 80 }), itemOf({ id: 2, name: '予備', room_id: 1, plan_x_cm: 0, plan_y_cm: 0 })],
    })
    render(<PlanList plan={toPlan(graph, 1)} onSelect={() => {}} selected={{ type: 'item', id: 2 }} />)
    expect(screen.getByRole('button', { name: '予備' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: '予備' }).closest('li')).toHaveClass('is-current')
    expect(screen.getByRole('button', { name: 'PC' })).not.toHaveAttribute('aria-current')
  })

  test('置いてあるものの一覧に、同じ名前のボタンが 2 つ無い', () => {
    const graph = graphOf({
      rooms: [roomOf({ id: 1 })],
      items: [
        itemOf({ id: 1, name: 'PC', room_id: 1, plan_x_cm: 120, plan_y_cm: 80 }),
        itemOf({ id: 2, name: '予備の PC', room_id: 1, plan_x_cm: 200, plan_y_cm: 80 }),
      ],
    })
    render(<PlanList plan={toPlan(graph, 1)} onSelect={() => {}} />)
    expectUniqueNames(screen.getByRole('list', { name: '置いてあるもの' }))
  })
})
