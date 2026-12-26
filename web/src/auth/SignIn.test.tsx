import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { loadGoogleScript, renderGoogleButton } from './google'
import SignIn from './SignIn'

vi.mock('./google', () => ({
  loadGoogleScript: vi.fn(),
  renderGoogleButton: vi.fn(),
}))

const load = vi.mocked(loadGoogleScript)
const renderButton = vi.mocked(renderGoogleButton)

beforeEach(() => {
  load.mockReset()
  renderButton.mockReset()
  // 本物の Google のボタンの代わりに、入れ物にボタンを 1 つ入れる
  renderButton.mockImplementation((el) => {
    const b = document.createElement('button')
    b.textContent = 'Google でログイン'
    el.append(b)
  })
})

describe('SignIn', () => {
  test('ロゴは飾りの画像（アプリの名前を、見出しに続けて 2 度読み上げない）', () => {
    load.mockReturnValue(new Promise(() => {}))
    const { container } = render(<SignIn clientId="cid" busy={false} onCredential={() => {}} />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.querySelector('img.logo-full')).toHaveAttribute('alt', '')
  })

  test('スクリプトを読めないと、文と「もう一度試す」が出る。押すと読み込みをやり直し、ボタンが出る', async () => {
    load.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(undefined)
    const user = userEvent.setup()
    render(<SignIn clientId="cid" busy={false} onCredential={() => {}} />)

    expect(await screen.findByText('Google のログインを読み込めません')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'もう一度試す' }))

    expect(await screen.findByRole('button', { name: 'Google でログイン' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
    expect(renderButton).toHaveBeenCalledWith(expect.any(HTMLElement), 'cid', expect.any(Function))
    expect(screen.queryByText('Google のログインを読み込めません')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'もう一度試す' })).not.toBeInTheDocument()
  })

  test('クライアント ID が空なら「設定されていません」。スクリプトは読まない', () => {
    render(<SignIn clientId="" busy={false} onCredential={() => {}} />)
    expect(screen.getByText('このサーバでは、Google ログインが設定されていません')).toBeInTheDocument()
    expect(load).not.toHaveBeenCalled()
  })
})
