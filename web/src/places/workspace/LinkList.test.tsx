import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import type { ItemLink } from '../links'
import LinkList from './LinkList'

const hdmi: ItemLink = {
  key: 'k4',
  portId: 21,
  portLabel: 'HDMI 入力',
  other: { itemId: 1, title: 'PC', portLabel: 'HDMI 出力' },
  cable: { itemId: 4, label: 'HDMI ケーブル（1.5 m）' },
  warnings: [],
}
const usb: ItemLink = {
  key: 'c3',
  portId: 22,
  portLabel: 'USB-C',
  other: { itemId: 3, title: '予備の PC', portLabel: 'LAN' },
  cable: null,
  warnings: ['端子の形が合いません'],
}

describe('LinkList', () => {
  test('見出しは「つながり」。行は、端子 → 相手の実物 — 相手の端子、ケーブルの名前', () => {
    render(<LinkList links={[hdmi, usb]} free={0} />)
    const section = screen.getByRole('region', { name: 'つながり' })
    expect(within(section).getByRole('heading', { level: 3, name: 'つながり' })).toBeInTheDocument()
    const rows = within(section).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('HDMI 入力 → PC — HDMI 出力')
    expect(rows[0]).toHaveTextContent('HDMI ケーブル（1.5 m）')
    expect(rows[1]).toHaveTextContent('USB-C → 予備の PC — LAN')
    // onPick が無ければ、ボタンにならない
    expect(within(section).queryByRole('button')).not.toBeInTheDocument()
    // 空きが 0 のときは出さない
    expect(within(section).queryByText(/空き/)).not.toBeInTheDocument()
  })

  test('警告は ⚠ と文（line-warning）', () => {
    render(<LinkList links={[usb]} free={0} />)
    const warning = screen.getByText('端子の形が合いません')
    expect(warning.closest('.line-warning')).not.toBeNull()
    expect(warning.closest('.line-warning')).toHaveTextContent('⚠ 端子の形が合いません')
  })

  test('onPick があり canPick が真の行だけ、ボタン（名前は「（端子）のつながりを選ぶ: （相手）」）。押すと onPick', async () => {
    const onPick = vi.fn()
    render(<LinkList links={[hdmi, usb]} free={0} onPick={onPick} canPick={(l) => l.key === 'k4'} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveAccessibleName('HDMI 入力のつながりを選ぶ: PC')
    await userEvent.click(buttons[0])
    expect(onPick).toHaveBeenCalledWith(hdmi)
    // ボタンにならない行も、文は出る
    expect(screen.getAllByRole('listitem')[1]).toHaveTextContent('USB-C → 予備の PC — LAN')
  })

  test('canPick が無ければ、すべての行がボタン', () => {
    render(<LinkList links={[hdmi, usb]} free={0} onPick={vi.fn()} />)
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'HDMI 入力のつながりを選ぶ: PC',
      'USB-Cのつながりを選ぶ: 予備の PC',
    ])
  })

  test('note と extra を、行に添える', () => {
    render(
      <LinkList links={[hdmi, usb]} free={0} note={(l) => (l.key === 'c3' ? '（この図に無い）' : null)} extra={(l) => (l.key === 'k4' ? <span>直線 2 m</span> : null)} />,
    )
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('直線 2 m')
    expect(rows[0]).not.toHaveTextContent('（この図に無い）')
    expect(rows[1]).toHaveTextContent('（この図に無い）')
  })

  test('つながりが 0 のときは「つながっていません」。空きは「空き n」', () => {
    render(<LinkList links={[]} free={2} />)
    expect(screen.getByText('つながっていません')).toBeInTheDocument()
    expect(screen.getByText('空き 2')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })
})
