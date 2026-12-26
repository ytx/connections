import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, test } from 'vitest'
import { newPort, type PortRow } from './form'
import PortsEditor from './PortsEditor'
import { expectUniqueNames } from '../test/names'

function Harness({ initial }: { initial: PortRow[] }) {
  const [ports, setPorts] = useState(initial)
  return <PortsEditor ports={ports} errors={{}} onChange={setPorts} />
}

const row = (extra: Partial<PortRow>): PortRow => ({ ...newPort(), ...extra })
const options = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((o) => [(o as HTMLOptionElement).value, o.textContent])

describe('PortsEditor', () => {
  test('上へ・下へ・消すはアイコンだけ（名前はポートの番号つき、title は短い言葉）。ポートの一覧に、同じ名前のボタンが 2 つ無い', () => {
    const { container } = render(<Harness initial={[row({ shape: 'hdmi' }), row({ shape: 'rj45' })]} />)
    expectUniqueNames(container.querySelector('ol')!)
    const up = screen.getByRole('button', { name: 'ポート 2 を上へ' })
    expect(up).toHaveAttribute('title', '上へ')
    expect(up.textContent).toBe('')
    expect(screen.getByRole('button', { name: 'ポート 1 を下へ' })).toHaveAttribute('title', '下へ')
    expect(screen.getByRole('button', { name: 'ポート 2 を消す' })).toHaveAttribute('title', '消す')
    expect(screen.getByRole('button', { name: 'ポート 1 を複製' })).toHaveTextContent('複製')
    expect(screen.getByRole('button', { name: 'ポートを足す' })).toHaveTextContent('ポートを足す')
  })

  test('名前の欄が空の行に、作られる名前が手がかり（placeholder）として出る。番号は名前なしの行だけで数える', () => {
    render(
      <Harness
        initial={[
          row({ shape: 'hdmi', direction: 'in' }),
          row({ label: 'HDMI 2', shape: 'hdmi', direction: 'in' }),
          row({ shape: 'hdmi', direction: 'in' }),
          row({ shape: 'usb-c' }),
        ]}
      />,
    )
    const placeholders = screen.getAllByLabelText(/^ポート \d+ の表示名$/).map((e) => e.getAttribute('placeholder'))
    expect(placeholders).toEqual(['HDMI 入力 1', 'HDMI 2', 'HDMI 入力 2', 'USB-C'])
  })

  test('名前の欄に、手がかりの文「空なら、形と向きから名前を作ります」が結び付いている（文は 1 回だけ）', () => {
    render(<Harness initial={[row({ shape: 'hdmi' }), row({ shape: 'rj45' })]} />)
    expect(screen.getAllByText('空なら、形と向きから名前を作ります')).toHaveLength(1)
    for (const input of screen.getAllByLabelText(/^ポート \d+ の表示名$/))
      expect(input).toHaveAccessibleDescription('空なら、形と向きから名前を作ります')
  })

  test('名前の無い行を複製すると、2 行とも名前は空のまま。手がかりが「HDMI 入力 1」「HDMI 入力 2」', async () => {
    const user = userEvent.setup()
    render(<Harness initial={[row({ shape: 'hdmi', gender: 'female', direction: 'in' })]} />)
    expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAttribute('placeholder', 'HDMI 入力')
    await user.click(screen.getByRole('button', { name: 'ポート 1 を複製' }))
    const inputs = screen.getAllByLabelText(/^ポート \d+ の表示名$/) as HTMLInputElement[]
    expect(inputs.map((e) => e.value)).toEqual(['', ''])
    expect(inputs.map((e) => e.getAttribute('placeholder'))).toEqual(['HDMI 入力 1', 'HDMI 入力 2'])
  })

  test('形を変えると、向きの選びの項目が形に合った言葉になる。値は none、in、out のまま', async () => {
    const user = userEvent.setup()
    render(<Harness initial={[row({})]} />)
    const direction = screen.getByLabelText('ポート 1 の向き')
    expect(options(direction)).toEqual([
      ['none', '指定なし'],
      ['in', '入力'],
      ['out', '出力'],
    ])
    await user.selectOptions(screen.getByLabelText('ポート 1 の形'), 'USB-A')
    expect(options(direction)).toEqual([
      ['none', '指定なし'],
      ['in', 'デバイス'],
      ['out', 'ホスト'],
    ])
    await user.selectOptions(direction, 'ホスト')
    expect(direction).toHaveValue('out')
    expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAttribute('placeholder', 'USB-A ホスト')
    await user.selectOptions(screen.getByLabelText('ポート 1 の形'), 'AC（コンセント）')
    expect(options(direction)).toEqual([
      ['none', '指定なし'],
      ['in', '受電'],
      ['out', '給電'],
    ])
    expect(screen.getByLabelText('ポート 1 の表示名')).toHaveAttribute('placeholder', 'AC（コンセント） 給電')
  })
})
