import { describe, expect, test } from 'vitest'
import { cableDefinition, graphDefinitionOf, itemOf } from '../../test/places'
import { cableLabel, distanceText, itemTitle, lengthLabel, planLinkLabel, warningTexts } from './labels'

describe('itemTitle', () => {
  test('名前があれば、名前', () => {
    expect(itemTitle(itemOf({ name: '書斎の PC' }), graphDefinitionOf())).toBe('書斎の PC')
  })

  test('名前が無ければ、メーカー、型番、製品名を空白でつなぐ', () => {
    expect(itemTitle(itemOf(), graphDefinitionOf())).toBe('メーカー PC-1 パソコン')
  })

  test('メーカーだけ空なら、型番と製品名', () => {
    expect(itemTitle(itemOf(), graphDefinitionOf({ maker: '' }))).toBe('PC-1 パソコン')
  })
})

describe('cableLabel', () => {
  const cable = itemOf({ id: 4, definition_id: 3 })

  test('長さ 200 → 「2 m」', () => {
    expect(cableLabel(cable, { ...cableDefinition(), cable_length_cm: 200 })).toBe('HDMI ケーブル（2 m）')
  })

  test('長さ 50 → 「50 cm」', () => {
    expect(cableLabel(cable, { ...cableDefinition(), cable_length_cm: 50 })).toBe('HDMI ケーブル（50 cm）')
  })

  test('長さ 150.5 → 「150.5 cm」', () => {
    expect(cableLabel(cable, { ...cableDefinition(), cable_length_cm: 150.5 })).toBe('HDMI ケーブル（150.5 cm）')
  })

  test('実物の長さが、定義の長さより優先', () => {
    expect(cableLabel({ ...cable, cable_length_cm: 300 }, cableDefinition())).toBe('HDMI ケーブル（3 m）')
  })

  test('長さが無ければ、題名だけ。名前があれば名前', () => {
    expect(cableLabel(cable, { ...cableDefinition(), cable_length_cm: null })).toBe('HDMI ケーブル')
    expect(cableLabel({ ...cable, name: '予備' }, cableDefinition())).toBe('予備（150 cm）')
  })

  test('lengthLabel', () => {
    expect(lengthLabel(100)).toBe('1 m')
    expect(lengthLabel(250)).toBe('250 cm')
  })
})

describe('warningTexts', () => {
  test('形、オス・メス、向き', () => {
    expect(warningTexts({ warning: 'shape', directionWarning: null })).toEqual(['端子の形が合いません'])
    expect(warningTexts({ warning: 'gender', directionWarning: '出力' })).toEqual([
      'オスとメスの組み合わせが合いません',
      '出力どうしをつないでいます',
    ])
    expect(warningTexts({ warning: null, directionWarning: null })).toEqual([])
  })

  test('向きの警告は、ぶつかっている向きの言葉で', () => {
    expect(warningTexts({ warning: null, directionWarning: 'ホスト' })).toEqual(['ホストどうしをつないでいます'])
    expect(warningTexts({ warning: null, directionWarning: '入力' })).toEqual(['入力どうしをつないでいます'])
    expect(warningTexts({ warning: null, directionWarning: '給電' })).toEqual(['給電どうしをつないでいます'])
  })
})

describe('distanceText と planLinkLabel（配置図の線）', () => {
  test('距離の表し方は lengthLabel と同じ', () => {
    expect(distanceText(141.4)).toBe('直線 141.4 cm')
    expect(distanceText(200)).toBe('直線 2 m')
    expect(distanceText(0)).toBe('直線 0 m')
  })

  test('ケーブルのラベルと、直線距離を「／」でつなぐ', () => {
    expect(planLinkLabel('HDMI ケーブル（2 m）', 141.4)).toBe('HDMI ケーブル（2 m）／直線 141.4 cm')
  })
})
