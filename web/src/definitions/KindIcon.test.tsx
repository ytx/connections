import { render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import KindIcon from './KindIcon'

describe('KindIcon', () => {
  test.each([
    ['device', '機器'],
    ['cable', 'ケーブル'],
    ['adapter', 'アダプタ'],
  ] as const)('%s は「%s」という名前の画像', (kind, name) => {
    render(<KindIcon kind={kind} />)
    const img = screen.getByRole('img', { name })
    expect(img).toHaveAttribute('title', name)
    expect(img.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  test('3 つの種類は、別のアイコンで描かれる', () => {
    const html = (['device', 'cable', 'adapter'] as const).map((k) => {
      const { container, unmount } = render(<KindIcon kind={k} />)
      const h = container.innerHTML
      unmount()
      return h
    })
    expect(new Set(html).size).toBe(3)
  })
})
