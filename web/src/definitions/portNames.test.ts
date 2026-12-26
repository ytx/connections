import { describe, expect, test } from 'vitest'
import { portNames } from './portNames'
import type { Direction } from './types'

const p = (label: string, shape: string, direction: Direction = 'none') => ({ label, shape, direction })

describe('portNames', () => {
  test('名前があれば、その名前（前後の空白を除く）', () => {
    expect(portNames([p('HDMI 1', 'hdmi', 'in'), p('  背面 LAN ', 'rj45')])).toEqual(['HDMI 1', '背面 LAN'])
  })

  test('名前が無ければ、形の表示名と向きの言葉', () => {
    expect(portNames([p('', 'hdmi', 'in')])).toEqual(['HDMI 入力'])
    expect(portNames([p('  ', 'hdmi', 'out')])).toEqual(['HDMI 出力'])
  })

  test('同じ形と向きの名前なしが 2 つ以上なら、並びの順に番号', () => {
    expect(portNames([p('', 'hdmi', 'in'), p('', 'hdmi', 'in')])).toEqual(['HDMI 入力 1', 'HDMI 入力 2'])
  })

  test('番号は、名前なしだけで数える（間に名前ありや、ほかの形が混ざっても）', () => {
    expect(portNames([p('', 'hdmi', 'in'), p('HDMI 2', 'hdmi', 'in'), p('', 'hdmi', 'out'), p('', 'hdmi', 'in')])).toEqual([
      'HDMI 入力 1',
      'HDMI 2',
      'HDMI 出力',
      'HDMI 入力 2',
    ])
  })

  test('向きが指定なしなら、形の表示名だけ', () => {
    expect(portNames([p('', 'usb-c')])).toEqual(['USB-C'])
    expect(portNames([p('', 'usb-c'), p('', 'usb-c')])).toEqual(['USB-C 1', 'USB-C 2'])
  })

  test('向きの言葉は、形に合ったもの', () => {
    expect(portNames([p('', 'usb-a', 'out')])).toEqual(['USB-A ホスト'])
    expect(portNames([p('', 'ac', 'in')])).toEqual(['AC（コンセント） 受電'])
  })

  test('知らない形は、コードのまま', () => {
    expect(portNames([p('', 'usb-z', 'in')])).toEqual(['usb-z 入力'])
  })

  test('利用者が付けた名前と重なっても、何もしない', () => {
    expect(portNames([p('HDMI 入力', 'hdmi', 'in'), p('', 'hdmi', 'in')])).toEqual(['HDMI 入力', 'HDMI 入力'])
  })

  test('空の配列は、空の配列', () => {
    expect(portNames([])).toEqual([])
  })
})
