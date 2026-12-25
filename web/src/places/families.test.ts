import { describe, expect, test } from 'vitest'
import { PORT_SHAPES } from '../definitions/portShapes'
import { FAMILIES, SHAPE_FAMILY, dimmed, familiesOf, familyLabel, familyOf, parseOnly, withOnly } from './families'

describe('places/families', () => {
  test('仲間は 6 つ。ラベルは「USB」「映像」「ネットワーク」「電源」「音声」「そのほか」', () => {
    expect(FAMILIES).toEqual([
      { id: 'usb', label: 'USB' },
      { id: 'video', label: '映像' },
      { id: 'network', label: 'ネットワーク' },
      { id: 'power', label: '電源' },
      { id: 'audio', label: '音声' },
      { id: 'other', label: 'そのほか' },
    ])
    expect(familyLabel('power')).toBe('電源')
  })

  test('形と仲間の対応（設計書 5.6）', () => {
    const of = (shapes: string[]) => shapes.map(familyOf)
    expect(of(['usb-a', 'usb-b', 'usb-c', 'usb-micro-b', 'usb-mini-b', 'lightning'])).toEqual(Array(6).fill('usb'))
    expect(of(['hdmi', 'hdmi-mini', 'hdmi-micro', 'displayport', 'mini-displayport', 'dvi', 'vga'])).toEqual(Array(7).fill('video'))
    expect(of(['rj45', 'rj11', 'sfp'])).toEqual(Array(3).fill('network'))
    expect(of(['ac', 'iec-c13-c14', 'iec-c5-c6', 'iec-c7-c8', 'dc-barrel'])).toEqual(Array(5).fill('power'))
    expect(of(['audio-3.5mm', 'audio-6.35mm', 'rca', 'optical', 'xlr', 'speaker'])).toEqual(Array(6).fill('audio'))
    expect(of(['coax-f', 'other'])).toEqual(['other', 'other'])
  })

  test('知らない形は「そのほか」', () => {
    expect(familyOf('thunderbolt-9')).toBe('other')
    expect(familyOf('')).toBe('other')
  })

  test('ポートの形の一覧（PORT_SHAPES）のすべてに、仲間が決めてある（形を足したら、ここが落ちる）', () => {
    const missing = PORT_SHAPES.map((s) => s.code).filter((code) => !(code in SHAPE_FAMILY))
    expect(missing).toEqual([])
    // 表に、一覧に無い形が混ざっていない
    const codes = new Set(PORT_SHAPES.map((s) => s.code))
    expect(Object.keys(SHAPE_FAMILY).filter((code) => !codes.has(code))).toEqual([])
  })

  test('familiesOf：形の並びの仲間を、重ねずに、FAMILIES の順で', () => {
    expect(familiesOf(['ac', 'hdmi', 'dc-barrel', 'usb-c'])).toEqual(['usb', 'video', 'power'])
    expect(familiesOf([])).toEqual([])
  })

  test('parseOnly：6 つの値だけを受ける。無い・知らない値は null（すべて）', () => {
    expect(parseOnly('power')).toBe('power')
    expect(parseOnly('other')).toBe('other')
    expect(parseOnly(null)).toBeNull()
    expect(parseOnly('')).toBeNull()
    expect(parseOnly('POWER')).toBeNull()
    expect(parseOnly('hdmi')).toBeNull()
    expect(parseOnly('toString')).toBeNull()
  })

  test('withOnly：パスに ?only= を付ける。null なら付けない', () => {
    expect(withOnly('/places/1/diagrams/2', 'usb')).toBe('/places/1/diagrams/2?only=usb')
    expect(withOnly('/places/1/plan', null)).toBe('/places/1/plan')
  })

  test('dimmed：絞っていて、その仲間の形を持たず、見えている線の端でもないときだけ薄い', () => {
    expect(dimmed(null, ['hdmi'], false)).toBe(false)
    expect(dimmed('usb', ['hdmi', 'rj45'], false)).toBe(true)
    expect(dimmed('usb', ['hdmi', 'usb-c'], false)).toBe(false)
    expect(dimmed('usb', ['hdmi'], true)).toBe(false)
    expect(dimmed('usb', [], false)).toBe(true)
  })
})
