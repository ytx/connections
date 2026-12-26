import { describe, expect, test } from 'vitest'
import { diffResponseOf, portOf } from '../test/definitions'
import { diffPortNamer, emptySelection, fieldLabel, selectAll, toggle, toMergeBody } from './merge'

// サーバの DefinitionInput::FIELDS と同じ 11 個
const FIELDS = ['kind', 'maker', 'model', 'name', 'purchase_url', 'manual_url', 'memo', 'width_cm', 'depth_cm', 'height_cm', 'cable_length_cm']

describe('merge', () => {
  test('最初は何も選ばれていない', () => {
    expect(emptySelection()).toEqual({ fields: [], add_ports: [], update_ports: [], remove_ports: [] })
  })

  test('toggle で入り、もう 1 回で外れる。ほかの組は変えない', () => {
    const a = toggle(emptySelection(), 'fields', 'name')
    expect(a.fields).toEqual(['name'])
    const b = toggle(a, 'add_ports', 'aaaaaaaaaaaaaaaa')
    expect(b).toEqual({ fields: ['name'], add_ports: ['aaaaaaaaaaaaaaaa'], update_ports: [], remove_ports: [] })
    expect(toggle(b, 'fields', 'name').fields).toEqual([])
    // 元の選択は書き換えない
    expect(a.add_ports).toEqual([])
  })

  test('selectAll は、使っているポート（in_use）を除いて、すべて選ぶ', () => {
    const r = diffResponseOf()
    r.diff.ports.missing.push({ port: portOf('1111111111111111', '使っている'), in_use: true })
    expect(selectAll(r.diff)).toEqual({
      fields: ['name', 'width_cm'],
      add_ports: ['aaaaaaaaaaaaaaaa'],
      update_ports: ['0123456789abcdef'],
      remove_ports: ['fedcba9876543210'],
    })
  })

  test('toMergeBody は、自分と相手の版番号、相手の id と、選んだキーの 4 つのリストを作る', () => {
    const r = diffResponseOf()
    let s = toggle(emptySelection(), 'add_ports', 'aaaaaaaaaaaaaaaa')
    s = toggle(s, 'fields', 'width_cm')
    s = toggle(s, 'fields', 'name')
    expect(toMergeBody(r, s)).toEqual({
      version: 3,
      other_id: 9,
      other_version: 5,
      // 差分の並びのとおり
      fields: ['name', 'width_cm'],
      add_ports: ['aaaaaaaaaaaaaaaa'],
      update_ports: [],
      remove_ports: [],
    })
  })

  test('toMergeBody は、差分に無いキーと、使っているポートを送らない', () => {
    const r = diffResponseOf()
    r.diff.ports.missing = [{ port: portOf('fedcba9876543210', '出力 1'), in_use: true }]
    let s = toggle(emptySelection(), 'fields', 'memo')
    s = toggle(s, 'remove_ports', 'fedcba9876543210')
    expect(toMergeBody(r, s)).toMatchObject({ fields: [], remove_ports: [] })
  })

  test('fieldLabel は、11 個すべてに、空でない日本語を返す', () => {
    for (const f of FIELDS) {
      const label = fieldLabel(f)
      expect(label, f).not.toBe('')
      expect(label, f).not.toBe(f)
      expect(label, f).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/)
    }
    expect(fieldLabel('name')).toBe('製品名')
    expect(fieldLabel('maker')).toBe('メーカー')
    expect(fieldLabel('width_cm')).toBe('幅')
  })
})

describe('diffPortNamer', () => {
  const minePorts = [
    portOf('1111111111111111', '', { shape: 'hdmi', direction: 'in' }),
    portOf('2222222222222222', 'HDMI 2', { shape: 'hdmi', direction: 'in' }),
    portOf('3333333333333333', '', { shape: 'hdmi', direction: 'in' }),
  ]
  const names = diffPortNamer(minePorts)

  test('自分の側は、自分の定義の並びの中で作る（番号まで）', () => {
    expect(names.mine(minePorts[0])).toBe('HDMI 入力 1')
    expect(names.mine(minePorts[1])).toBe('HDMI 2')
    expect(names.mine(minePorts[2])).toBe('HDMI 入力 2')
  })

  test('自分の定義の並びに無いポートと、相手の側は、そのポートだけで作る（番号なし）', () => {
    const stray = portOf('9999999999999999', '', { shape: 'hdmi', direction: 'in' })
    expect(names.mine(stray)).toBe('HDMI 入力')
    expect(names.other(minePorts[0])).toBe('HDMI 入力')
    expect(names.other(minePorts[1])).toBe('HDMI 2')
  })
})
