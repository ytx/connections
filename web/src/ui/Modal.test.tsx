import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import DeleteButton from '../places/diagram/DeleteButton'
import Modal from './Modal'
import { useRequestClose } from './modalClose'

// アプリの根（#root）の中に、開くボタンと、後ろのボタンを置いて描く（本物と同じく、モーダルは body の直下に出る）
function setup(props: { guard?: () => boolean; withField?: boolean; onClose?: () => void; busy?: boolean; deleteButton?: boolean } = {}) {
  const root = document.createElement('div')
  root.id = 'root'
  document.body.appendChild(root)
  const onClose = props.onClose ?? vi.fn()
  function Harness() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          開く
        </button>
        <button type="button">後ろのボタン</button>
        {open && (
          <Modal
            title="見出し"
            guard={props.guard}
            busy={props.busy}
            onClose={() => {
              onClose()
              setOpen(false)
            }}
          >
            {props.withField && (
              <label>
                名前
                <input />
              </label>
            )}
            <button type="button">中のボタン</button>
            {props.deleteButton && <DeleteButton label="削除する" confirmText="消します" busy={false} onConfirm={() => {}} />}
          </Modal>
        )}
      </>
    )
  }
  const r = render(<Harness />, { container: root })
  return { ...r, root, onClose, user: userEvent.setup() }
}

async function openIt(s: ReturnType<typeof setup>) {
  await s.user.click(screen.getByRole('button', { name: '開く' }))
  return screen.getByRole('dialog', { name: '見出し' })
}

describe('Modal', () => {
  test('role="dialog"、aria-modal、見出しが名前。#root の外（body の直下）に出て、#root は inert', async () => {
    const s = setup()
    const dialog = await openIt(s)
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(s.root).not.toContainElement(dialog)
    expect(s.root).toHaveAttribute('inert')
    expect(within(dialog).getByRole('heading', { name: '見出し' })).toBeInTheDocument()
  })

  test('欄が無ければ、開いたとき閉じるボタンへ焦点', async () => {
    const s = setup()
    const dialog = await openIt(s)
    expect(within(dialog).getByRole('button', { name: '閉じる' })).toHaveFocus()
  })

  test('欄があれば、最初の欄へ焦点', async () => {
    const s = setup({ withField: true })
    await openIt(s)
    expect(screen.getByRole('textbox', { name: '名前' })).toHaveFocus()
  })

  test('Tab と Shift+Tab は、モーダルの中で回る（後ろへ出ない）', async () => {
    const s = setup()
    const dialog = await openIt(s)
    const close = within(dialog).getByRole('button', { name: '閉じる' })
    const inner = within(dialog).getByRole('button', { name: '中のボタン' })
    expect(close).toHaveFocus()
    await s.user.tab()
    expect(inner).toHaveFocus()
    await s.user.tab()
    expect(close).toHaveFocus()
    await s.user.tab({ shift: true })
    expect(inner).toHaveFocus()
  })

  test('Esc で閉じ、開いたボタンへ焦点が戻る。#root の inert が外れる', async () => {
    const s = setup()
    await openIt(s)
    await s.user.keyboard('{Escape}')
    expect(s.onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(s.root).not.toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: '開く' })).toHaveFocus()
  })

  test('閉じるボタンで閉じる', async () => {
    const s = setup()
    const dialog = await openIt(s)
    await s.user.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(s.onClose).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '開く' })).toHaveFocus()
  })

  test('背景を押しても閉じない', async () => {
    const s = setup()
    const dialog = await openIt(s)
    await s.user.click(dialog.parentElement!)
    expect(s.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('中の部品が Esc を受けて preventDefault したら、モーダルは閉じない', async () => {
    const s = setup()
    const dialog = await openIt(s)
    const inner = within(dialog).getByRole('button', { name: '中のボタン' })
    inner.addEventListener('keydown', (e) => e.key === 'Escape' && e.preventDefault())
    inner.focus()
    await s.user.keyboard('{Escape}')
    expect(s.onClose).not.toHaveBeenCalled()
  })

  test('guard が真なら、閉じる前に確かめる。「書き続ける」なら閉じない。Esc も確かめだけを閉じる', async () => {
    const s = setup({ guard: () => true })
    const dialog = await openIt(s)
    await s.user.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(within(dialog).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    expect(s.onClose).not.toHaveBeenCalled()
    // 確かめが出たら、焦点は「書き続ける」（中の欄の「やめる」と、同じ名前にしない）
    expect(within(dialog).getByRole('button', { name: '書き続ける' })).toHaveFocus()
    await s.user.click(within(dialog).getByRole('button', { name: '書き続ける' }))
    expect(s.onClose).not.toHaveBeenCalled()
    expect(within(dialog).queryByText('書きかけがあります。閉じますか')).not.toBeInTheDocument()

    await s.user.keyboard('{Escape}')
    expect(within(dialog).getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await s.user.keyboard('{Escape}')
    expect(within(dialog).queryByText('書きかけがあります。閉じますか')).not.toBeInTheDocument()
    expect(s.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('guard が真で、「書きかけを捨てて閉じる」なら閉じる', async () => {
    const s = setup({ guard: () => true })
    const dialog = await openIt(s)
    await s.user.keyboard('{Escape}')
    await s.user.click(within(dialog).getByRole('button', { name: '書きかけを捨てて閉じる' }))
    expect(s.onClose).toHaveBeenCalledTimes(1)
  })

  test('guard が偽なら、確かめずに閉じる', async () => {
    const s = setup({ guard: () => false })
    await openIt(s)
    await s.user.keyboard('{Escape}')
    expect(s.onClose).toHaveBeenCalledTimes(1)
  })

  test('キーの繰り返し（押しっぱなし）の Esc は無視する', async () => {
    const s = setup()
    await openIt(s)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', repeat: true })
    expect(s.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('busy の間は、Esc でも閉じるボタンでも閉じない。閉じるボタンは aria-disabled。焦点が外（body）にあっても閉じない', async () => {
    const s = setup({ busy: true })
    const dialog = await openIt(s)
    const close = within(dialog).getByRole('button', { name: '閉じる' })
    expect(close).toHaveAttribute('aria-disabled', 'true')
    await s.user.keyboard('{Escape}')
    await s.user.click(close)
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(s.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('guard の確かめが出ている間に busy になったら、「書きかけを捨てて閉じる」も aria-disabled で、押しても閉じない', async () => {
    const root = document.createElement('div')
    root.id = 'root'
    document.body.appendChild(root)
    const onClose = vi.fn()
    const user = userEvent.setup()
    const view = (busy: boolean) => (
      <Modal title="見出し" guard={() => true} busy={busy} onClose={onClose}>
        <button type="button">中のボタン</button>
      </Modal>
    )
    const r = render(view(false), { container: root })
    await user.keyboard('{Escape}')
    const discard = screen.getByRole('button', { name: '書きかけを捨てて閉じる' })
    expect(discard).not.toHaveAttribute('aria-disabled')
    r.rerender(view(true))
    expect(discard).toHaveAttribute('aria-disabled', 'true')
    await user.click(discard)
    expect(onClose).not.toHaveBeenCalled()
    r.rerender(view(false))
    await user.click(discard)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('中の DeleteButton の確かめで Esc → 確かめだけが閉じ、モーダルは残る', async () => {
    const s = setup({ deleteButton: true })
    const dialog = await openIt(s)
    await s.user.click(within(dialog).getByRole('button', { name: '削除する' }))
    expect(within(dialog).getByRole('button', { name: 'やめる' })).toHaveFocus()
    await s.user.keyboard('{Escape}')
    expect(within(dialog).queryByText('消します')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '削除する' })).toHaveFocus()
    expect(s.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

// 中身から、閉じる代わりに別の動き（モーダルからモーダルへ移る、など）を、閉じるボタンと同じ道（busy、guard）で行う
describe('useRequestClose に動きを渡す', () => {
  function setupWith(guard: () => boolean, busy = false) {
    const root = document.createElement('div')
    root.id = 'root'
    document.body.appendChild(root)
    const onClose = vi.fn()
    const action = vi.fn()
    function Inner() {
      const request = useRequestClose()
      return (
        <button type="button" onClick={() => request?.(action)}>
          ほかへ移る
        </button>
      )
    }
    render(
      <Modal title="見出し" guard={guard} busy={busy} onClose={onClose}>
        <Inner />
      </Modal>,
      { container: root },
    )
    return { onClose, action, user: userEvent.setup() }
  }

  test('書きかけが無ければ、閉じずに、渡した動きだけを行う', async () => {
    const s = setupWith(() => false)
    await s.user.click(screen.getByRole('button', { name: 'ほかへ移る' }))
    expect(s.action).toHaveBeenCalledTimes(1)
    expect(s.onClose).not.toHaveBeenCalled()
  })

  test('書きかけがあれば確かめる。「書きかけを捨てて閉じる」で、閉じずに、渡した動きを行う。「書き続ける」なら何もしない', async () => {
    const s = setupWith(() => true)
    await s.user.click(screen.getByRole('button', { name: 'ほかへ移る' }))
    expect(s.action).not.toHaveBeenCalled()
    await s.user.click(screen.getByRole('button', { name: '書き続ける' }))
    expect(s.action).not.toHaveBeenCalled()
    await s.user.click(screen.getByRole('button', { name: 'ほかへ移る' }))
    await s.user.click(screen.getByRole('button', { name: '書きかけを捨てて閉じる' }))
    expect(s.action).toHaveBeenCalledTimes(1)
    expect(s.onClose).not.toHaveBeenCalled()
  })

  test('確かめの後に閉じるボタン（Esc）で確かめたときは、閉じる（前に渡した動きを残さない）', async () => {
    const s = setupWith(() => true)
    await s.user.click(screen.getByRole('button', { name: 'ほかへ移る' }))
    await s.user.click(screen.getByRole('button', { name: '書き続ける' }))
    await s.user.click(screen.getByRole('button', { name: '閉じる' }))
    await s.user.click(screen.getByRole('button', { name: '書きかけを捨てて閉じる' }))
    expect(s.onClose).toHaveBeenCalledTimes(1)
    expect(s.action).not.toHaveBeenCalled()
  })

  test('busy の間は、何もしない', async () => {
    const s = setupWith(() => false, true)
    await s.user.click(screen.getByRole('button', { name: 'ほかへ移る' }))
    expect(s.action).not.toHaveBeenCalled()
  })
})

// 読み込み直し・タブを閉じるとき（beforeunload）。書きかけがある間だけ、ブラウザの確かめを求める
describe('Modal の beforeunload', () => {
  function setupDraft() {
    const root = document.createElement('div')
    root.id = 'root'
    document.body.appendChild(root)
    function Harness() {
      const [open, setOpen] = useState(true)
      const [text, setText] = useState('')
      return open ? (
        <Modal title="見出し" guard={() => text !== ''} onClose={() => setOpen(false)}>
          <label>
            名前
            <input value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        </Modal>
      ) : null
    }
    render(<Harness />, { container: root })
    return userEvent.setup()
  }
  // 本物のブラウザと同じく、取り消せる beforeunload を window に送り、取り消されたか（確かめを求めたか）を返す
  const unload = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }

  test('書きかけがある間だけ、beforeunload を取り消す（ブラウザの確かめが出る）。無いとき・閉じた後は取り消さない', async () => {
    const user = setupDraft()
    expect(unload()).toBe(false)
    const input = screen.getByRole('textbox', { name: '名前' })
    await user.type(input, 'あ')
    expect(unload()).toBe(true)
    await user.clear(input)
    expect(unload()).toBe(false)
    await user.type(input, 'い')
    expect(unload()).toBe(true)
    // 閉じた（確かめて捨てた）後は、何も残さない
    await user.click(screen.getByRole('button', { name: '閉じる' }))
    await user.click(screen.getByRole('button', { name: '書きかけを捨てて閉じる' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(unload()).toBe(false)
  })
})
