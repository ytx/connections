import { screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { signedIn } from '../../test/definitions'
import { roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import RoomList from './RoomList'

describe('RoomList', () => {
  test('部屋の切り替えのリンク（いまの部屋に aria-current）、いまの部屋の名前と大きさ、操作のボタン', () => {
    const rooms = [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間', width_cm: 500, depth_cm: 350 })]
    renderWithProviders(<RoomList placeId={2} rooms={rooms} current={rooms[0]} />, { me: signedIn })
    const links = within(screen.getByRole('navigation', { name: '部屋' })).getAllByRole('link')
    expect(links.map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('aria-current')])).toEqual([
      ['書斎', '/places/2/plan/4', 'page'],
      ['居間', '/places/2/plan/5', null],
    ])
    expect(screen.getByRole('heading', { name: '書斎　400 × 300 cm' })).toBeInTheDocument()
    for (const name of ['名前と大きさを変える', '部屋を消す', '部屋を足す']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })
})
