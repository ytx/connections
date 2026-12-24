import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { renderWithProviders } from '../test/render'
import PlaceTabs from './PlaceTabs'

describe('PlaceTabs', () => {
  test('「結線図」と「配置図」のリンク。いまのほうに aria-current="page"', () => {
    const r = renderWithProviders(<PlaceTabs placeId={3} current="plan" />)
    const nav = screen.getByRole('navigation', { name: '結線図と配置図' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('aria-current')])).toEqual([
      ['結線図', '/places/3', null],
      ['配置図', '/places/3/plan', 'page'],
    ])
    r.unmount()
    renderWithProviders(<PlaceTabs placeId={3} current="diagram" />)
    expect(screen.getByRole('link', { name: '結線図' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '配置図' })).not.toHaveAttribute('aria-current')
  })
})
