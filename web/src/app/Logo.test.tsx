import { render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import Logo from './Logo'

describe('Logo', () => {
  test('full は横長のロゴ、mark は印だけ。どちらも名前は「Connections」', () => {
    const { unmount } = render(<Logo size="full" />)
    const full = screen.getByRole('img', { name: 'Connections' })
    expect(full).toHaveAttribute('src', expect.stringContaining('logo'))
    expect(full).toHaveClass('logo-full')
    unmount()
    render(<Logo size="mark" />)
    const mark = screen.getByRole('img', { name: 'Connections' })
    expect(mark).toHaveAttribute('src', expect.stringContaining('mark'))
    expect(mark).toHaveClass('logo-mark')
  })
})
