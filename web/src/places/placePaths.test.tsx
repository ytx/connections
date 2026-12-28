import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, test } from 'vitest'
import { PlaceBaseContext, usePlacePaths } from './placePaths'

// 図と図の間のリンクの行き先。土台（PlaceBaseContext）があれば、その道の下に作る（公開リンクの画面が /s/{合言葉} を渡す）
function pathsAt(route: string, base: ((placeId: number) => string) | null) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[route]}>
      <PlaceBaseContext value={base}>{children}</PlaceBaseContext>
    </MemoryRouter>
  )
  return renderHook(() => usePlacePaths(), { wrapper }).result.current
}

describe('usePlacePaths', () => {
  test('土台が無ければ、いまと同じ /places/{id}…', () => {
    const paths = pathsAt('/places/1', null)
    expect(paths.diagram(1)).toBe('/places/1')
    expect(paths.diagram(1, 5)).toBe('/places/1/diagrams/5')
    expect(paths.plan(1)).toBe('/places/1/plan')
    expect(paths.plan(1, 3)).toBe('/places/1/plan/3')
  })

  test('土台が (id) => "/s/abc" なら、その下に作る', () => {
    const paths = pathsAt('/s/abc', () => '/s/abc')
    expect(paths.diagram(1)).toBe('/s/abc')
    expect(paths.diagram(1, 5)).toBe('/s/abc/diagrams/5')
    expect(paths.plan(1)).toBe('/s/abc/plan')
    expect(paths.plan(1, 3)).toBe('/s/abc/plan/3')
  })

  test('土台があっても、いまの絞り方（?only=）を引き継ぐ', () => {
    const paths = pathsAt('/s/abc/diagrams/5?only=usb', () => '/s/abc')
    expect(paths.diagram(1, 5)).toBe('/s/abc/diagrams/5?only=usb')
    expect(paths.plan(1)).toBe('/s/abc/plan?only=usb')
    expect(paths.plan(1, 3)).toBe('/s/abc/plan/3?only=usb')
  })
})
