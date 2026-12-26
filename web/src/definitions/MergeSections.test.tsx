import { render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { portOf } from '../test/definitions'
import { emptySelection } from './merge'
import MergeSections from './MergeSections'
import type { Diff } from './types'

// 自分の定義：名前なしの HDMI 入力が 2 つと、USB-A ホスト（名前なし）
const minePorts = [
  portOf('1111111111111111', '', { shape: 'hdmi', direction: 'in' }),
  portOf('2222222222222222', '', { shape: 'hdmi', direction: 'in' }),
  portOf('3333333333333333', '', { shape: 'usb-a', direction: 'out' }),
]

const diff: Diff = {
  fields: [],
  ports: {
    added: [portOf('aaaaaaaaaaaaaaaa', '', { shape: 'hdmi', direction: 'in' }), portOf('bbbbbbbbbbbbbbbb', '', { shape: 'ac', direction: 'out' })],
    changed: [
      {
        port_key: '3333333333333333',
        mine: minePorts[2],
        other: portOf('3333333333333333', '', { shape: 'usb-a', direction: 'in' }),
      },
    ],
    missing: [
      { port: minePorts[0], in_use: false },
      { port: minePorts[1], in_use: true },
    ],
  },
  matched: 1,
  empty: false,
}

function renderSections() {
  return render(<MergeSections diff={diff} minePorts={minePorts} selection={emptySelection()} disabled={false} onToggle={() => {}} />)
}

describe('MergeSections', () => {
  test('自分の側の名前の無いポートは、自分の定義の並びの中で作った名前（番号つき）', () => {
    renderSections()
    const missing = screen.getByRole('region', { name: '自分にだけあるポート' })
    expect(within(missing).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual(['HDMI 入力 1', 'HDMI 入力 2'])
    expect(missing).toHaveTextContent('表示名HDMI 入力 1')
  })

  test('相手の側の名前の無いポートは、そのポートだけで作った名前（差分の応答は、相手の全部のポートを持たないため、番号なし）', () => {
    renderSections()
    const added = screen.getByRole('region', { name: '相手にだけあるポート' })
    expect(within(added).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual([
      'HDMI 入力',
      'AC（コンセント） 給電',
    ])
  })

  test('向きは、形に合った言葉で出す。違いのある行の名前は、自分の側の名前', () => {
    renderSections()
    const changed = screen.getByRole('region', { name: '違いのあるポート' })
    expect(within(changed).getByRole('checkbox', { name: 'USB-A ホスト' })).toBeInTheDocument()
    const marked = Array.from(changed.querySelectorAll('.changed')).map((m) => m.textContent)
    expect(marked).toEqual(['向きホスト', '向きデバイス'])
    const added = screen.getByRole('region', { name: '相手にだけあるポート' })
    expect(added).toHaveTextContent('向き給電')
  })
})
