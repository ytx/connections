import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { noteResponse } from '../api/offline'
import OfflineBand from './OfflineBand'

describe('OfflineBand', () => {
  afterEach(() => {
    act(() => noteResponse(null))
  })

  test('控えを使っていなければ、何も出さない', () => {
    const { container } = render(<OfflineBand />)
    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('控えを使っているとき、取得した時刻（端末の時刻）を添えて知らせる（role="status"）。null になったら消える', () => {
    render(<OfflineBand />)
    // 端末の時刻で 12 月 27 日 9 時 5 分
    act(() => noteResponse(new Date(2026, 11, 27, 9, 5, 30).toISOString()))
    expect(screen.getByRole('status')).toHaveTextContent('通信がありません。12月27日 9時05分に取得した内容です')
    act(() => noteResponse(new Date(2026, 0, 3, 23, 59).toISOString()))
    expect(screen.getByRole('status')).toHaveTextContent('通信がありません。1月3日 23時59分に取得した内容です')
    act(() => noteResponse(null))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('時刻が読めない値でも、文は出す（時刻を除く）', () => {
    render(<OfflineBand />)
    act(() => noteResponse('broken'))
    expect(screen.getByRole('status')).toHaveTextContent('通信がありません。前に取得した内容です')
  })
})
