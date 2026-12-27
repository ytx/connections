import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import DeleteButton from '../diagram/DeleteButton'
import { renderWithProviders } from '../../test/render'
import MenuButton from './MenuButton'
import NameForm from './NameForm'
import { useEscapeDeselect } from './useEscapeDeselect'
import { useSelection } from './useSelection'

type HarnessProps = { onCancelName?: () => void; initial?: boolean; blocked?: () => boolean; onDeselect?: () => void; onFocusEmpty?: () => void }

// 図・一覧・詳細を真似た、小さな画面。詳細の中に、名前の欄、消す前の確かめ、メニュー、偽の listbox を置く
function Harness({ onCancelName, initial = true, blocked, onDeselect, onFocusEmpty }: HarnessProps) {
  const selected = useSelection<string>({ exists: () => true, keyOf: (s) => s, show: () => {}, initial: () => (initial ? 'tv' : null) })
  const active = selected.current !== null
  useEscapeDeselect(
    active,
    () => {
      onDeselect?.()
      selected.clear()
    },
    selected.paneRef,
    () => {
      onFocusEmpty?.()
      selected.requestFocusEmpty()
    },
    blocked,
  )
  return (
    <>
      <div role="region" aria-label="図">
        <button type="button">図の箱</button>
      </div>
      <ul aria-label="一覧">
        <li>
          <button type="button">一覧の行</button>
        </li>
      </ul>
      <section aria-label="詳細">
        {active ? (
          <section ref={selected.paneRef} aria-label="選んだもの">
            <button type="button">詳細のボタン</button>
            <label>
              名前
              <input defaultValue="テレビ" />
            </label>
            <textarea aria-label="メモ" />
            <select aria-label="種類">
              <option>a</option>
            </select>
            <div contentEditable aria-label="書く所" tabIndex={0} />
            <DeleteButton label="実物を消す" confirmText="消します" busy={false} onConfirm={() => {}} />
            <MenuButton className="menu" popupClassName="menu-popup" button="並べ方" menu>
              {() => (
                <div role="menu">
                  <button type="button" role="menuitem">
                    名前の順
                  </button>
                </div>
              )}
            </MenuButton>
            <div role="listbox" aria-label="偽の一覧" tabIndex={0}>
              <div role="option" aria-selected="false">
                項目
              </div>
            </div>
            <div role="group" aria-label="名前のフォーム">
              <NameForm nameLabel="部屋の名前" tooManyText="多すぎます" submitLabel="作る" save={async () => true} onCancel={onCancelName} />
            </div>
          </section>
        ) : (
          <p ref={selected.emptyRef} tabIndex={-1}>
            何も選んでいません
          </p>
        )}
      </section>
    </>
  )
}

const esc = (el: Element = document.activeElement ?? document.body) => fireEvent.keyDown(el, { key: 'Escape' })

describe('useEscapeDeselect', () => {
  test('焦点が図にあるとき、Esc でやめる。焦点は動かさない', async () => {
    const focusEmpty = vi.fn()
    renderWithProviders(<Harness onFocusEmpty={focusEmpty} />)
    const box = screen.getByRole('button', { name: '図の箱' })
    box.focus()
    esc()
    expect(screen.queryByRole('region', { name: '選んだもの' })).toBeNull()
    expect(focusEmpty).not.toHaveBeenCalled()
    expect(box).toHaveFocus()
  })

  test('焦点が一覧の行にあるとき、Esc でやめる。焦点は行のまま', () => {
    renderWithProviders(<Harness />)
    const row = screen.getByRole('button', { name: '一覧の行' })
    row.focus()
    esc()
    expect(screen.queryByRole('region', { name: '選んだもの' })).toBeNull()
    expect(row).toHaveFocus()
  })

  test('焦点が詳細のボタンにあるとき、Esc でやめ、焦点は空の詳細の置き場へ', () => {
    renderWithProviders(<Harness />)
    screen.getByRole('button', { name: '詳細のボタン' }).focus()
    esc()
    expect(screen.queryByRole('region', { name: '選んだもの' })).toBeNull()
    expect(screen.getByText('何も選んでいません')).toHaveFocus()
  })

  test('焦点がどこにも無い（body）ときも、Esc でやめる', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />)
    esc(document.body)
    expect(deselect).toHaveBeenCalledTimes(1)
  })

  test('名前の欄・メモ・種類・書く所で Esc を押しても、やめない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />)
    for (const el of [
      screen.getByRole('textbox', { name: '名前' }),
      screen.getByRole('textbox', { name: 'メモ' }),
      screen.getByRole('combobox', { name: '種類' }),
      screen.getByLabelText('書く所'),
    ]) {
      el.focus()
      esc()
    }
    expect(deselect).not.toHaveBeenCalled()
    expect(screen.getByRole('region', { name: '選んだもの' })).toBeInTheDocument()
  })

  test('消す前の確かめが開いているとき、Esc は確かめだけを閉じ、やめない', async () => {
    const deselect = vi.fn()
    const r = renderWithProviders(<Harness onDeselect={deselect} />)
    await r.user.click(screen.getByRole('button', { name: '実物を消す' }))
    const confirm = screen.getByText('消します').parentElement as HTMLElement
    expect(within(confirm).getByRole('button', { name: 'やめる' })).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: '削除を確定する' })).toBeNull()
    expect(deselect).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '実物を消す' })).toHaveFocus()
  })

  test('メニューが開いているとき、Esc はメニューだけを閉じ、やめない', async () => {
    const deselect = vi.fn()
    const r = renderWithProviders(<Harness onDeselect={deselect} />)
    await r.user.click(screen.getByRole('button', { name: '並べ方' }))
    expect(screen.getByRole('menuitem', { name: '名前の順' })).toHaveFocus()
    await r.user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(deselect).not.toHaveBeenCalled()
  })

  test('名前のフォームで Esc を押すと、欄だけを閉じ（onCancel）、やめない', async () => {
    const deselect = vi.fn()
    const cancel = vi.fn()
    const r = renderWithProviders(<Harness onDeselect={deselect} onCancelName={cancel} />)
    // 欄の外の、フォームのボタンに焦点を置いても、フォームが Esc を受け取る
    within(screen.getByRole('group', { name: '名前のフォーム' })).getByRole('button', { name: '作る' }).focus()
    await r.user.keyboard('{Escape}')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(deselect).not.toHaveBeenCalled()
  })

  test('listbox の中では、やめない（偽の一覧。いまのアプリに、この形の部品は無い）', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />)
    screen.getByRole('listbox', { name: '偽の一覧' }).focus()
    esc()
    expect(deselect).not.toHaveBeenCalled()
  })

  test('ほかの部品が先に扱った Esc（defaultPrevented）では、やめない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />)
    const box = screen.getByRole('button', { name: '図の箱' })
    const stop = (e: KeyboardEvent) => e.preventDefault()
    box.addEventListener('keydown', stop)
    box.focus()
    esc()
    box.removeEventListener('keydown', stop)
    expect(deselect).not.toHaveBeenCalled()
  })

  test('モーダルが開いているとき（?m=）、やめない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />, { route: '/places/1?m=settings' })
    esc(document.body)
    expect(deselect).not.toHaveBeenCalled()
  })

  test('blocked が真のとき（線を引いている途中）、やめない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} blocked={() => true} />)
    esc(document.body)
    expect(deselect).not.toHaveBeenCalled()
  })

  test('何も選んでいないとき、何もしない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness initial={false} onDeselect={deselect} />)
    esc(document.body)
    expect(deselect).not.toHaveBeenCalled()
  })

  test('Esc 以外のキーでは、やめない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />)
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(deselect).not.toHaveBeenCalled()
  })

  test('変換中の Esc（isComposing）では、やめない', () => {
    const deselect = vi.fn()
    renderWithProviders(<Harness onDeselect={deselect} />)
    fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true })
    expect(deselect).not.toHaveBeenCalled()
  })
})
