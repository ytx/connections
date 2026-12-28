import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { useState, type ComponentProps } from 'react'
import type { ListRow, ListSort } from '../listRows'
import ItemList from './ItemList'

const pc: ListRow = { itemId: 1, kind: 'device', title: 'PC', shown: true, note: null, warning: null, action: null }
const spare: ListRow = { itemId: 3, kind: 'device', title: '予備の PC', shown: false, note: 'この図に無い', warning: null, action: 'put' }
const cable: ListRow = { itemId: 4, kind: 'cable', title: 'HDMI ケーブル（2 m）', shown: true, note: null, warning: '警告があります', action: null }
const router: ListRow = { itemId: 5, kind: 'device', title: 'ルーター', shown: false, note: 'この図に無い', warning: null, action: 'put' }
// 出ている行の文（配置図の位置）。一覧には出さない（詳細に出す）
const desk: ListRow = { itemId: 6, kind: 'device', title: '机の PC', shown: true, note: '左から 100 cm、奥から 80 cm', warning: null, action: null }

type Props = ComponentProps<typeof ItemList>

function renderList(over: Partial<Props> = {}) {
  const onSelect = vi.fn()
  const onAction = vi.fn()
  const onSort = vi.fn()
  const props: Props = {
    rows: [pc, spare, cable, router],
    sort: 'name',
    onSort,
    selectedId: null,
    onSelect,
    onAction,
    actionLabel: (row) => `${row.title}をこの図に載せる`,
    busy: false,
    ...over,
  }
  const user = userEvent.setup()
  const r = render(<ItemList {...props} />)
  return { ...r, user, onSelect, onAction, onSort }
}

const rows = () => within(screen.getByRole('list')).getAllByRole('listitem')

describe('ItemList', () => {
  afterEach(() => vi.restoreAllMocks())

  test('行は、種類の印、名前のボタン、⚠。名前のボタンは list-select', () => {
    renderList()
    expect(rows()).toHaveLength(4)
    const [first, second, third] = rows()
    const name = within(first).getByRole('button', { name: '機器 PC' })
    expect(name).toHaveClass('list-select')
    expect(name).toHaveAttribute('title', 'PC')
    expect(within(first).getByRole('img', { name: '機器' })).toBeInTheDocument()
    // 出ている行には、文もボタンも無い
    expect(first).not.toHaveClass('is-off')
    expect(within(first).getAllByRole('button')).toHaveLength(1)
    // 出ていない行は is-off。理由の文は、見える所には出さず、読み上げだけに残す（色だけで伝えない）
    expect(second).toHaveClass('is-off')
    expect(within(second).getByText('この図に無い')).toHaveClass('visually-hidden')
    expect(second.querySelector('.list-note')).toBeNull()
    expect(within(second).getByRole('button', { name: /^機器 予備の PC/ })).toHaveAccessibleName('機器 予備の PC この図に無い')
    // 警告は ⚠ と、読み上げの文
    expect(within(third).getByText('⚠')).toBeInTheDocument()
    expect(within(third).getByRole('button', { name: /^ケーブル HDMI/ })).toHaveAccessibleName('ケーブル HDMI ケーブル（2 m） 警告があります')
  })

  test('出ている行の文（配置図の位置）は、一覧に出さない（読み上げの名前にも入らない）', () => {
    renderList({ rows: [desk] })
    expect(screen.queryByText('左から 100 cm、奥から 80 cm')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^機器 机の PC/ })).toHaveAccessibleName('機器 机の PC')
  })

  test('選んでいる行に is-current と aria-current="true"。ほかの行には付かない', () => {
    renderList({ selectedId: 3 })
    const current = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-current') === 'true')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveAccessibleName('機器 予備の PC この図に無い')
    expect(rows()[1]).toHaveClass('is-current')
    expect(rows().filter((li) => li.classList.contains('is-current'))).toHaveLength(1)
  })

  test('名前を押すと onSelect（その行）', async () => {
    const r = renderList()
    await r.user.click(screen.getByRole('button', { name: '機器 ルーター この図に無い' }))
    expect(r.onSelect).toHaveBeenCalledWith(router)
  })

  test('右のボタンは、アイコンだけ。名前は行ごとに違う（実物の名前入り）。押すと onAction', async () => {
    const r = renderList()
    const put = screen.getByRole('button', { name: '予備の PCをこの図に載せる' })
    expect(put).toHaveClass('icon-button')
    expect(put).toHaveTextContent(/^$/)
    expect(screen.getByRole('button', { name: 'ルーターをこの図に載せる' })).toBeInTheDocument()
    await r.user.click(put)
    expect(r.onAction).toHaveBeenCalledWith(spare)
    expect(r.onSelect).not.toHaveBeenCalled()
  })

  test('busy の間は、右のボタンを押せない（aria-disabled）', async () => {
    const r = renderList({ busy: true })
    const put = screen.getByRole('button', { name: '予備の PCをこの図に載せる' })
    expect(put).toHaveAttribute('aria-disabled', 'true')
    await r.user.click(put)
    expect(r.onAction).not.toHaveBeenCalled()
  })

  test('並べ替えの切り替え（名前｜種類）は radiogroup。押すと onSort', async () => {
    const r = renderList()
    const group = screen.getByRole('radiogroup', { name: '並べ替え' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((x) => x.textContent)).toEqual(['名前', '種類'])
    expect(radios[0]).toHaveAttribute('aria-checked', 'true')
    expect(radios[1]).toHaveAttribute('aria-checked', 'false')
    await r.user.click(radios[1])
    expect(r.onSort).toHaveBeenCalledWith('kind')
  })

  test('並べ替えはキーボードで動く：選んでいるものだけが Tab で入り、左右の矢印で替わる', async () => {
    function Harness() {
      const [sort, setSort] = useState<ListSort>('name')
      return <ItemList rows={[pc]} sort={sort} onSort={setSort} selectedId={null} onSelect={() => {}} onAction={() => {}} actionLabel={() => ''} busy={false} />
    }
    const user = userEvent.setup()
    render(<Harness />)
    const [byName, byKind] = within(screen.getByRole('radiogroup', { name: '並べ替え' })).getAllByRole('radio')
    expect(byName).toHaveAttribute('tabindex', '0')
    expect(byKind).toHaveAttribute('tabindex', '-1')
    await user.tab()
    expect(byName).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(byKind).toHaveFocus()
    expect(byKind).toHaveAttribute('aria-checked', 'true')
    expect(byKind).toHaveAttribute('tabindex', '0')
    // 端で回る
    await user.keyboard('{ArrowRight}')
    expect(byName).toHaveFocus()
    expect(byName).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{ArrowLeft}')
    expect(byKind).toHaveAttribute('aria-checked', 'true')
  })

  test('0 行：「実物は、まだありません」と、足すへ切り替えるボタン（並べ替えは出さない）', () => {
    renderList({ rows: [], emptyAction: <button type="button">実物を足す</button> })
    expect(screen.getByText('実物は、まだありません')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '実物を足す' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  test('選んでいる行が変わったら、見える所へ寄せる（block: nearest）', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    try {
      const { rerender } = renderList({ selectedId: null })
      expect(scroll).not.toHaveBeenCalled()
      const props = {
        rows: [pc, spare, cable, router],
        sort: 'name' as const,
        onSort: () => {},
        onSelect: () => {},
        onAction: () => {},
        actionLabel: () => '',
        busy: false,
      }
      rerender(<ItemList {...props} selectedId={5} />)
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scroll.mock.contexts[0]).toBe(rows()[3])
    } finally {
      // @ts-expect-error jsdom には無いので、元に戻す
      delete Element.prototype.scrollIntoView
    }
  })

  test('載せるのが失敗してボタンが残ったら、後で別の道でボタンが消えても、焦点は勝手に移らない', async () => {
    function Harness() {
      const [list, setList] = useState<ListRow[]>([pc, spare])
      const [busy, setBusy] = useState(false)
      return (
        <>
          <ItemList
            rows={list}
            sort="name"
            onSort={() => {}}
            selectedId={null}
            onSelect={() => {}}
            // 送って、失敗する（行は変わらない）
            onAction={() => {
              setBusy(true)
              return new Promise<boolean>((resolve) =>
                setTimeout(() => {
                  setBusy(false)
                  resolve(false)
                }, 0),
              )
            }}
            actionLabel={(row) => `${row.title}をこの図に載せる`}
            busy={busy}
          />
          <button
            type="button"
            onClick={(e) => {
              // 焦点を外してから行を替える（焦点が行き場を失った状態で、ボタンが消える）
              e.currentTarget.blur()
              setList((xs) => xs.map((x) => (x.itemId === 3 ? { ...x, shown: true, note: null, action: null } : x)))
            }}
          >
            ほかの画面で載せる
          </button>
        </>
      )
    }
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '予備の PCをこの図に載せる' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '予備の PCをこの図に載せる' })).not.toHaveAttribute('aria-disabled'))
    await user.click(screen.getByRole('button', { name: 'ほかの画面で載せる' }))
    expect(screen.queryByRole('button', { name: '予備の PCをこの図に載せる' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '機器 予備の PC' })).not.toHaveFocus()
  })

  test('右のボタンで載せて、ボタンが消えたら、焦点はその行の名前のボタンへ', async () => {
    function Harness() {
      const [list, setList] = useState<ListRow[]>([pc, spare])
      return (
        <ItemList
          rows={list}
          sort="name"
          onSort={() => {}}
          selectedId={null}
          onSelect={() => {}}
          onAction={(row) => setList((xs) => xs.map((x) => (x.itemId === row.itemId ? { ...x, shown: true, note: null, action: null } : x)))}
          actionLabel={(row) => `${row.title}をこの図に載せる`}
          busy={false}
        />
      )
    }
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '予備の PCをこの図に載せる' }))
    expect(screen.queryByRole('button', { name: '予備の PCをこの図に載せる' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '機器 予備の PC' })).toHaveFocus()
  })
})
