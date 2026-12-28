import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import UpdateBand from './UpdateBand'

describe('UpdateBand', () => {
  test('「新しい版があります」と「読み込み直す」が出る。閉じるボタンは無い', () => {
    render(<UpdateBand onReload={() => {}} />)
    const band = screen.getByRole('status')
    expect(band).toHaveTextContent('新しい版があります')
    expect(screen.getByRole('button', { name: '読み込み直す' })).toHaveAttribute('type', 'button')
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  test('「読み込み直す」を押すと、onReload が 1 回', async () => {
    const onReload = vi.fn()
    render(<UpdateBand onReload={onReload} />)
    await userEvent.click(screen.getByRole('button', { name: '読み込み直す' }))
    expect(onReload).toHaveBeenCalledTimes(1)
  })
})
