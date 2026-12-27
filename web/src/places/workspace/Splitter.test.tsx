import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import Splitter from './Splitter'

type HarnessProps = {
  orientation: 'vertical' | 'horizontal'
  initial: number
  min: number
  max: number
  step?: number
  pxPerUnit?: () => number
  ariaFactor?: number
  onChange?: (n: number) => void
  onReset?: () => void
}

// 値を持つ入れ物（onChange で値が変わる）
function Harness({ orientation, initial, min, max, step = 16, pxPerUnit, ariaFactor, onChange, onReset = () => {} }: HarnessProps) {
  const [value, setValue] = useState(initial)
  return (
    <Splitter
      orientation={orientation}
      label="境目"
      value={value}
      min={min}
      max={max}
      step={step}
      pxPerUnit={pxPerUnit}
      ariaFactor={ariaFactor}
      onChange={(n) => {
        onChange?.(n)
        setValue(n)
      }}
      onReset={onReset}
    />
  )
}

const separator = () => screen.getByRole('separator', { name: '境目' })

describe('Splitter', () => {
  test('separator。焦点が当たり、向きと値（今、最小、最大）を伝える', () => {
    render(<Harness orientation="vertical" initial={360} min={240} max={600} />)
    const s = separator()
    expect(s).toHaveAttribute('tabindex', '0')
    expect(s).toHaveAttribute('aria-orientation', 'vertical')
    expect(s).toHaveAttribute('aria-valuenow', '360')
    expect(s).toHaveAttribute('aria-valuemin', '240')
    expect(s).toHaveAttribute('aria-valuemax', '600')
  })

  test('割合の値は、aria の値を百分率の整数で伝える（ariaFactor）', () => {
    render(<Harness orientation="horizontal" initial={0.3} min={0.2} max={0.8} ariaFactor={100} pxPerUnit={() => 500} />)
    const s = separator()
    expect(s).toHaveAttribute('aria-orientation', 'horizontal')
    expect(s).toHaveAttribute('aria-valuenow', '30')
    expect(s).toHaveAttribute('aria-valuemin', '20')
    expect(s).toHaveAttribute('aria-valuemax', '80')
  })

  test('縦の境目：引くと、動いた分（横）だけ値が変わる。範囲を超えない。離した後は動かない', () => {
    const onChange = vi.fn()
    render(<Harness orientation="vertical" initial={360} min={240} max={600} onChange={onChange} />)
    const s = separator()
    fireEvent.pointerDown(s, { clientX: 100, clientY: 10, pointerId: 1, button: 0 })
    fireEvent.pointerMove(s, { clientX: 150, clientY: 90, pointerId: 1 })
    expect(onChange).toHaveBeenLastCalledWith(410)
    fireEvent.pointerMove(s, { clientX: 1000, clientY: 90, pointerId: 1 })
    expect(onChange).toHaveBeenLastCalledWith(600)
    fireEvent.pointerMove(s, { clientX: -1000, clientY: 90, pointerId: 1 })
    expect(onChange).toHaveBeenLastCalledWith(240)
    fireEvent.pointerUp(s, { clientX: -1000, pointerId: 1 })
    onChange.mockClear()
    fireEvent.pointerMove(s, { clientX: 300, pointerId: 1 })
    expect(onChange).not.toHaveBeenCalled()
  })

  test('横の境目：引くと、動いた分（縦）を、1 単位あたりの px で割った分だけ変わる', () => {
    const onChange = vi.fn()
    render(<Harness orientation="horizontal" initial={0.5} min={0.2} max={0.8} pxPerUnit={() => 400} onChange={onChange} />)
    const s = separator()
    fireEvent.pointerDown(s, { clientX: 0, clientY: 200, pointerId: 1, button: 0 })
    fireEvent.pointerMove(s, { clientX: 300, clientY: 240, pointerId: 1 })
    expect(onChange.mock.lastCall?.[0]).toBeCloseTo(0.6)
    fireEvent.pointerUp(s, { clientY: 240, pointerId: 1 })
  })

  test('引いている間は、引いている印（data-dragging）', () => {
    render(<Harness orientation="vertical" initial={360} min={240} max={600} />)
    const s = separator()
    fireEvent.pointerDown(s, { clientX: 100, pointerId: 1, button: 0 })
    expect(s).toHaveAttribute('data-dragging', 'true')
    fireEvent.pointerUp(s, { clientX: 100, pointerId: 1 })
    expect(s).not.toHaveAttribute('data-dragging')
  })

  test('縦の境目：← → で step ずつ。↑ ↓ は効かない。Home・End で端', async () => {
    const user = userEvent.setup()
    render(<Harness orientation="vertical" initial={360} min={240} max={600} />)
    const s = separator()
    s.focus()
    await user.keyboard('{ArrowRight}')
    expect(s).toHaveAttribute('aria-valuenow', '376')
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(s).toHaveAttribute('aria-valuenow', '344')
    await user.keyboard('{ArrowUp}{ArrowDown}')
    expect(s).toHaveAttribute('aria-valuenow', '344')
    await user.keyboard('{End}')
    expect(s).toHaveAttribute('aria-valuenow', '600')
    await user.keyboard('{ArrowRight}')
    expect(s).toHaveAttribute('aria-valuenow', '600')
    await user.keyboard('{Home}')
    expect(s).toHaveAttribute('aria-valuenow', '240')
    await user.keyboard('{ArrowLeft}')
    expect(s).toHaveAttribute('aria-valuenow', '240')
  })

  test('横の境目：↑ ↓ で step（px）ずつ。← → は効かない', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness orientation="horizontal" initial={0.5} min={0.2} max={0.8} pxPerUnit={() => 400} ariaFactor={100} onChange={onChange} />)
    const s = separator()
    s.focus()
    await user.keyboard('{ArrowDown}')
    expect(onChange.mock.lastCall?.[0]).toBeCloseTo(0.54)
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(onChange.mock.lastCall?.[0]).toBeCloseTo(0.46)
    onChange.mockClear()
    await user.keyboard('{ArrowLeft}{ArrowRight}')
    expect(onChange).not.toHaveBeenCalled()
    await user.keyboard('{End}')
    expect(s).toHaveAttribute('aria-valuenow', '80')
  })

  test('ダブルクリックで onReset', async () => {
    const user = userEvent.setup()
    const onReset = vi.fn()
    render(<Harness orientation="vertical" initial={500} min={240} max={600} onReset={onReset} />)
    await user.dblClick(separator())
    expect(onReset).toHaveBeenCalledTimes(1)
  })
})
