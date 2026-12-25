import { screen } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../test/definitions'
import { roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import RoomList from './RoomList'

describe('RoomList', () => {
  test('いまの部屋の名前と大きさ、操作のボタン。部屋の切り替え（上の帯にある）は出さない', () => {
    const rooms = [roomOf({ id: 4 }), roomOf({ id: 5, name: '居間', width_cm: 500, depth_cm: 350 })]
    renderWithProviders(<RoomList placeId={2} rooms={rooms} current={rooms[0]} onGone={vi.fn()} />, { me: signedIn })
    expect(screen.queryByRole('navigation', { name: '部屋' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '書斎　400 × 300 cm' })).toBeInTheDocument()
    for (const name of ['名前と大きさを変える', '部屋を消す', '部屋を足す']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })
})
