import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { furnitureOf } from '../../test/places'
import FurnitureList from './FurnitureList'

type Props = ComponentProps<typeof FurnitureList>

const desk = furnitureOf({ id: 8, name: '机', width_cm: 120, depth_cm: 60 })
const shelf = furnitureOf({ id: 9, name: '棚', width_cm: 80, depth_cm: 30 })
const bed = furnitureOf({ id: 10, name: 'ベッド', width_cm: 100, depth_cm: 200 })

function renderList(over: Partial<Props> = {}) {
  const onSelect = vi.fn()
  const props: Props = { furniture: [desk, shelf, bed], selectedId: null, onSelect, ...over }
  const user = userEvent.setup()
  const r = render(<FurnitureList {...props} />)
  return { ...r, user, onSelect }
}

const region = () => screen.getByRole('region', { name: '家具' })
const rows = () => within(region()).getAllByRole('listitem')

describe('FurnitureList', () => {
  afterEach(() => vi.restoreAllMocks())

  test('見出し「家具」。行は、名前と大きさ「幅 × 奥行き cm」。名前の順（日本語の並び）', () => {
    renderList()
    expect(within(region()).getByRole('heading', { name: '家具' })).toBeInTheDocument()
    const expected = [
      ['棚', '棚 80 × 30 cm'],
      ['ベッド', 'ベッド 100 × 200 cm'],
      ['机', '机 120 × 60 cm'],
    ]
      .sort((a, b) => a[0].localeCompare(b[0], 'ja'))
      .map(([, text]) => text)
    expect(rows().map((li) => li.textContent)).toEqual(expected)
    // 名前のボタンは、一覧の行と同じ見た目（list-select）
    expect(within(region()).getByRole('button', { name: '机' })).toHaveClass('list-select')
  })

  test('名前を押すと onSelect（家具の id）', async () => {
    const r = renderList()
    await r.user.click(screen.getByRole('button', { name: '棚' }))
    expect(r.onSelect).toHaveBeenCalledWith(9)
  })

  test('選んでいる行に aria-current="true" と is-current。ほかの行には付かない', () => {
    renderList({ selectedId: 8 })
    expect(screen.getByRole('button', { name: '机' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: '棚' })).not.toHaveAttribute('aria-current')
    expect(rows().filter((li) => li.classList.contains('is-current'))).toHaveLength(1)
  })

  test('家具が無いときは「家具は、まだありません」', () => {
    renderList({ furniture: [] })
    expect(within(region()).getByText('家具は、まだありません')).toBeInTheDocument()
    expect(within(region()).queryByRole('list')).not.toBeInTheDocument()
  })

  test('選んでいる行が変わったら、その行を見える所へ寄せる', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    try {
      const r = renderList()
      expect(scroll).not.toHaveBeenCalled()
      r.rerender(<FurnitureList furniture={[desk, shelf, bed]} selectedId={9} onSelect={vi.fn()} />)
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(scroll.mock.contexts[0]).toBe(rows().find((li) => li.textContent?.startsWith('棚')))
    } finally {
      // @ts-expect-error jsdom には無いので、元に戻す
      delete Element.prototype.scrollIntoView
    }
  })
})
