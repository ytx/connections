import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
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

  test('describedBy は aria-describedby（押せない理由など、見える説明を指す）', () => {
    render(
      <>
        <IconButton icon={IconAdd} label="消す" disabled describedBy="why" onClick={() => {}} />
        <span id="why">最後の場所は消せません</span>
      </>,
    )
    expect(screen.getByRole('button', { name: '消す' })).toHaveAccessibleDescription('最後の場所は消せません')
  })

  test('expanded は aria-expanded、ref は button 要素、className は足される', () => {
    const ref = createRef<HTMLButtonElement>()
    render(<IconButton icon={IconAdd} label="開く" expanded={false} ref={ref} className="extra" onClick={() => {}} />)
    const b = screen.getByRole('button', { name: '開く' })
    expect(b).toHaveAttribute('aria-expanded', 'false')
    expect(b).toHaveClass('icon-button', 'extra')
    expect(ref.current).toBe(b)
  })

  test('busy でも disabled でもないときは、aria-disabled を付けない', () => {
    render(<IconButton icon={IconAdd} label="足す" onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '足す' })).not.toHaveAttribute('aria-disabled')
  })

  test('danger は赤い見た目（クラス）、pressed は aria-pressed', () => {
    const { rerender } = render(<IconButton icon={IconAdd} label="消す" danger onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '消す' })).toHaveClass('icon-button-danger')
    rerender(<IconButton icon={IconAdd} label="絞る" pressed onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '絞る' })).toHaveAttribute('aria-pressed', 'true')
    rerender(<IconButton icon={IconAdd} label="絞る" pressed={false} onClick={() => {}} />)
    expect(screen.getByRole('button', { name: '絞る' })).toHaveAttribute('aria-pressed', 'false')
  })

  test('Space でも、押せるときは呼ばれ、busy・disabled のときは呼ばれない', async () => {
    const user = userEvent.setup()
    const ok = vi.fn()
    const no = vi.fn()
    render(
      <>
        <IconButton icon={IconAdd} label="ふつう" onClick={ok} />
        <IconButton icon={IconAdd} label="送信中" busy onClick={no} />
        <IconButton icon={IconAdd} label="押せない" disabled onClick={no} />
      </>,
    )
    for (const name of ['ふつう', '送信中', '押せない']) {
      screen.getByRole('button', { name }).focus()
      await user.keyboard(' ')
    }
    expect(ok).toHaveBeenCalledTimes(1)
    expect(no).not.toHaveBeenCalled()
  })

  test('showLabel：見える文字が名前になり、aria-label と title は付かない（ボタンもリンクも）', () => {
    render(
      <MemoryRouter>
        <IconButton icon={IconAdd} label="取り込む" showLabel onClick={() => {}} />
        <IconButton as="link" to="/p/1" icon={IconAdd} label="結線図" showLabel />
      </MemoryRouter>,
    )
    const b = screen.getByRole('button', { name: '取り込む' })
    expect(b).toHaveTextContent('取り込む')
    expect(b).not.toHaveAttribute('aria-label')
    expect(b).not.toHaveAttribute('title')
    expect(b).toHaveClass('icon-button-labeled')
    const a = screen.getByRole('link', { name: '結線図' })
    expect(a).toHaveTextContent('結線図')
    expect(a).not.toHaveAttribute('aria-label')
    expect(a).not.toHaveAttribute('title')
  })

  test('as="link" と to で、リンクになる（名前と title つき）。いつも押せる。current は aria-current', () => {
    const { container } = render(
      <MemoryRouter>
        <IconButton as="link" to="/p/1" icon={IconAdd} label="結線図へ" />
        <IconButton as="link" to="/p/2" icon={IconAdd} label="配置図へ" current="page" />
      </MemoryRouter>,
    )
    const a = screen.getByRole('link', { name: '結線図へ' })
    expect(a).toHaveAttribute('href', '/p/1')
    expect(a).toHaveAttribute('title', '結線図へ')
    expect(a).not.toHaveAttribute('aria-current')
    expect(a).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('link', { name: '配置図へ' })).toHaveAttribute('aria-current', 'page')
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  test('型：label は必須。リンクには busy・disabled・pressed を渡せない', () => {
    const els = [
      // @ts-expect-error label が無い
      <IconButton key="a" icon={IconAdd} onClick={() => {}} />,
      // @ts-expect-error リンクに disabled は渡せない
      <IconButton key="b" as="link" to="/" icon={IconAdd} label="x" disabled />,
      // @ts-expect-error リンクに busy は渡せない
      <IconButton key="c" as="link" to="/" icon={IconAdd} label="x" busy />,
      // @ts-expect-error リンクに pressed は渡せない
      <IconButton key="d" as="link" to="/" icon={IconAdd} label="x" pressed />,
    ]
    expect(els).toHaveLength(4)
  })
})
