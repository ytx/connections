import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { IconAdd } from './icons'
import IconButton from './IconButton'

describe('IconButton', () => {
  test('名前（label）で見つかり、title は既定で label と同じ。SVG は aria-hidden', () => {
    const { container } = render(<IconButton icon={IconAdd} label="新しく登録する" onClick={() => {}} />)
    const b = screen.getByRole('button', { name: '新しく登録する' })
    expect(b).toHaveAttribute('type', 'button')
    expect(b).toHaveAttribute('title', '新しく登録する')
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  test('title を渡すと、title だけ変わる（名前は label のまま）', () => {
    render(<IconButton icon={IconAdd} label="足す" title="足す（N）" onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '足す' })).toHaveAttribute('title', '足す（N）')
  })

  test('押すと onClick が呼ばれる', async () => {
    const onClick = vi.fn()
    render(<IconButton icon={IconAdd} label="足す" onClick={onClick} />)
    await userEvent.click(screen.getByRole('button', { name: '足す' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  test.each([['busy'], ['disabled']] as const)('%s のとき、aria-disabled で、焦点は入るが、押しても呼ばれない', async (flag) => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<IconButton icon={IconAdd} label="足す" onClick={onClick} {...{ [flag]: true }} />)
    const b = screen.getByRole('button', { name: '足す' })
    expect(b).toHaveAttribute('aria-disabled', 'true')
    expect(b).not.toBeDisabled()
    await user.tab()
    expect(b).toHaveFocus()
    await user.click(b)
    await user.keyboard('{Enter}')
    expect(onClick).not.toHaveBeenCalled()
  })

  test('busy でも disabled でもないときは、aria-disabled を付けない', () => {
    render(<IconButton icon={IconAdd} label="足す" onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '足す' })).not.toHaveAttribute('aria-disabled')
  })

  test('danger は赤い見た目（クラス）、pressed は aria-pressed', () => {
    const { rerender } = render(<IconButton icon={IconAdd} label="消す" danger onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '消す' })).toHaveClass('danger')
    rerender(<IconButton icon={IconAdd} label="絞る" pressed onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '絞る' })).toHaveAttribute('aria-pressed', 'true')
    rerender(<IconButton icon={IconAdd} label="絞る" pressed={false} onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '絞る' })).toHaveAttribute('aria-pressed', 'false')
  })

  test('as="link" と to で、リンクになる（名前と title つき）', () => {
    const { container } = render(
      <MemoryRouter>
        <IconButton as="link" to="/p/1" icon={IconAdd} label="結線図へ" />
      </MemoryRouter>,
    )
    const a = screen.getByRole('link', { name: '結線図へ' })
    expect(a).toHaveAttribute('href', '/p/1')
    expect(a).toHaveAttribute('title', '結線図へ')
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  test('label は必須（型で強制する）', () => {
    // @ts-expect-error label が無い
    const el = <IconButton icon={IconAdd} onClick={() => {}} />
    expect(el).toBeTruthy()
  })
})
