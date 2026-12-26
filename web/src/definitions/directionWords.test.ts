import { describe, expect, test } from 'vitest'
import { SHAPE_FAMILY } from '../places/families'
import { clashWord, directionWord, POWER_SHAPES, USB_SHAPES } from './directionWords'
import { PORT_SHAPES } from './portShapes'

describe('directionWord', () => {
  test('USB の仲間はホストとデバイス、電源の仲間は給電と受電、そのほかは出力と入力', () => {
    expect(directionWord('usb-c', 'out')).toBe('ホスト')
    expect(directionWord('usb-a', 'in')).toBe('デバイス')
    expect(directionWord('ac', 'out')).toBe('給電')
    expect(directionWord('dc-barrel', 'in')).toBe('受電')
    expect(directionWord('hdmi', 'out')).toBe('出力')
    expect(directionWord('hdmi', 'in')).toBe('入力')
  })

  test('知らない形は、出力と入力', () => {
    expect(directionWord('usb-z', 'out')).toBe('出力')
    expect(directionWord('usb-z', 'in')).toBe('入力')
    expect(directionWord('', 'in')).toBe('入力')
  })

  test('指定なしは、どの形でも「指定なし」', () => {
    for (const shape of ['usb-c', 'ac', 'hdmi', 'usb-z', '']) expect(directionWord(shape, 'none')).toBe('指定なし')
  })
})

describe('clashWord', () => {
  test('両端の言葉が同じなら、その言葉', () => {
    expect(clashWord('usb-a', 'usb-c', 'out')).toBe('ホスト')
    expect(clashWord('ac', 'iec-c13-c14', 'in')).toBe('受電')
    expect(clashWord('hdmi', 'displayport', 'in')).toBe('入力')
  })

  test('違えば、出力か入力', () => {
    expect(clashWord('usb-c', 'hdmi', 'out')).toBe('出力')
    expect(clashWord('usb-c', 'ac', 'in')).toBe('入力')
  })
})

describe('形の仲間', () => {
  // places/families.ts は図と一緒に後から読み込むので、directionWords.ts からは読まない。集合が同じことを、ここで見張る
  const familyShapes = (family: string) =>
    Object.entries(SHAPE_FAMILY)
      .filter(([, f]) => f === family)
      .map(([shape]) => shape)
      .sort()

  test('USB の仲間と電源の仲間は、families.ts の usb、power と同じ集合', () => {
    expect([...USB_SHAPES].sort()).toEqual(familyShapes('usb'))
    expect([...POWER_SHAPES].sort()).toEqual(familyShapes('power'))
  })

  test('どの形も、PORT_SHAPES にある', () => {
    const codes = PORT_SHAPES.map((s) => s.code)
    for (const shape of [...USB_SHAPES, ...POWER_SHAPES]) expect(codes).toContain(shape)
  })
})
