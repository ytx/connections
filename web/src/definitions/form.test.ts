import { describe, expect, test } from 'vitest'
import {
  bindPortErrors,
  duplicatePort,
  emptyForm,
  fieldErrorTarget,
  fromDetail,
  movePort,
  newPort,
  removePort,
  rowErrorKey,
  toInput,
  type FormState,
  type PortRow,
} from './form'
import type { Detail } from './types'

const row = (label: string, extra: Partial<PortRow> = {}): PortRow => ({ ...newPort(), label, ...extra })

function input(state: FormState) {
  const r = toInput(state)
  if (!r.ok) throw new Error(`誤り: ${JSON.stringify(r.errors)}`)
  return r.input
}

const base: FormState = { ...emptyForm(), name: 'USB ハブ' }

describe('toInput', () => {
  test('空の大きさは null。"12.5" は 12.5。全角の "１２" は 12。前後の空白は除く', () => {
    const i = input({ ...base, width_cm: '', depth_cm: '12.5', height_cm: ' １２ ' })
    expect(i.width_cm).toBeNull()
    expect(i.depth_cm).toBe(12.5)
    expect(i.height_cm).toBe(12)
  })

  test('全角の小数点も半角にする', () => {
    expect(input({ ...base, width_cm: '１２．５' }).width_cm).toBe(12.5)
  })

  test('数値でない大きさは、その欄の誤り（サーバと同じ文）', () => {
    const r = toInput({ ...base, width_cm: 'abc', depth_cm: '1.2.3', height_cm: '5' })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors).toEqual({ width_cm: '数字で入れてください', depth_cm: '数字で入れてください' })
  })

  test('製品名が空でも、型番があれば誤りなし', () => {
    expect(input({ ...base, model: 'X-1', name: '' }).name).toBe('')
  })

  test('型番と製品名の両方が空（空白だけを含む）なら、製品名の欄の誤り（サーバと同じ文）', () => {
    for (const blank of ['', '  ', '\u3000']) {
      const r = toInput({ ...base, model: blank, name: blank })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.errors).toEqual({ name: '型番か製品名の、どちらかを入れてください' })
    }
  })

  test('ポートの名前が空でも、誤りなし', () => {
    expect(input({ ...base, ports: [row('', { shape: 'hdmi', gender: 'female', direction: 'in' })] }).ports[0].label).toBe('')
  })

  test('ケーブルの長さは、種類がケーブルのときだけ送る。ほかは null で、確かめない', () => {
    expect(input({ ...base, kind: 'cable', cable_length_cm: '150' }).cable_length_cm).toBe(150)
    expect(input({ ...base, kind: 'device', cable_length_cm: 'abc' }).cable_length_cm).toBeNull()
  })

  test('空のリンクは null。ポートは、行の識別のための key を送らない。port_key は、あるときだけ', () => {
    const i = input({
      ...base,
      purchase_url: '',
      manual_url: 'https://connections.example.com/m',
      ports: [row('A', { port_key: '0123456789abcdef', shape: 'hdmi', gender: 'male', direction: 'out' }), row('B')],
    })
    expect(i.purchase_url).toBeNull()
    expect(i.manual_url).toBe('https://connections.example.com/m')
    expect(i.ports).toEqual([
      { port_key: '0123456789abcdef', label: 'A', shape: 'hdmi', gender: 'male', standard: '', direction: 'out' },
      { label: 'B', shape: '', gender: '', standard: '', direction: 'none' },
    ])
  })
})

describe('fromDetail', () => {
  test('fromDetail と toInput の往復で、内容が変わらない', () => {
    const detail: Detail = {
      id: 1,
      kind: 'cable',
      maker: 'メーカー',
      model: 'C-2',
      name: 'HDMI ケーブル',
      version: 2,
      updated_at: '2026-01-01T00:00:00Z',
      import_count: 0,
      mine: true,
      generic: false,
      hidden: false,
      source: null,
      my_copy_ids: [],
      purchase_url: 'https://connections.example.com/buy',
      manual_url: null,
      memo: '1 行目\n2 行目',
      width_cm: 12.5,
      depth_cm: 4,
      height_cm: null,
      cable_length_cm: 200,
      ports: [
        { port_key: '0123456789abcdef', label: 'A 側', shape: 'hdmi', gender: 'male', standard: 'HDMI 2.1', direction: 'out' },
        { port_key: 'fedcba9876543210', label: 'B 側', shape: 'hdmi-micro', gender: 'male', standard: '', direction: 'none' },
      ],
      copies: [],
      item_count: 0,
    }
    const {
      id: _id,
      version: _v,
      updated_at: _u,
      import_count: _c,
      mine: _m,
      generic: _g,
      hidden: _h,
      source: _s,
      my_copy_ids: _y,
      copies: _p,
      item_count: _n,
      ...expected
    } = detail
    expect(input(fromDetail(detail))).toEqual(expected)
  })
})

describe('ポートの操作', () => {
  test('newPort の向きは、指定なし', () => {
    expect(newPort().direction).toBe('none')
  })

  test('duplicatePort は、表示名の末尾の数字を 1 増やし、port_key なしで、すぐ後ろに足す', () => {
    const ports = [
      row('HDMI 1', { port_key: '0123456789abcdef', shape: 'hdmi', gender: 'female', standard: 'HDMI 2.1', direction: 'out' }),
      row('LAN'),
    ]
    const once = duplicatePort(ports, 0)
    expect(once.map((p) => p.label)).toEqual(['HDMI 1', 'HDMI 2', 'LAN'])
    expect(once[1]).toMatchObject({ shape: 'hdmi', gender: 'female', standard: 'HDMI 2.1', direction: 'out' })
    expect(once[1].port_key).toBeUndefined()
    expect(once[1].key).not.toBe(once[0].key)
    expect(duplicatePort(ports, 1).map((p) => p.label)).toEqual(['HDMI 1', 'LAN', 'LAN 2'])
    expect(duplicatePort([row('USB 09')], 0)[1].label).toBe('USB 10')
    // 名前の無い行（空白だけも）は、名前を空のまま複製する（番号は portNames が付ける）
    expect(duplicatePort([row('')], 0)[1].label).toBe('')
    expect(duplicatePort([row('  ')], 0)[1].label).toBe('')
    // 元の配列は変えない
    expect(ports).toHaveLength(2)
  })

  test('movePort は 1 つ動かす。上端の上、下端の下は、そのまま', () => {
    const ports = [row('A'), row('B'), row('C')]
    expect(movePort(ports, 1, -1).map((p) => p.label)).toEqual(['B', 'A', 'C'])
    expect(movePort(ports, 1, 1).map((p) => p.label)).toEqual(['A', 'C', 'B'])
    expect(movePort(ports, 0, -1)).toBe(ports)
    expect(movePort(ports, 2, 1)).toBe(ports)
  })

  test('removePort は、その行を除く', () => {
    const ports = [row('A'), row('B'), row('C')]
    expect(removePort(ports, 1).map((p) => p.label)).toEqual(['A', 'C'])
  })
})

describe('fieldErrorTarget', () => {
  test('ports.2.label は 3 行目（番号 2）の表示名。行だけ、欄だけも返す', () => {
    expect(fieldErrorTarget('ports.2.label')).toEqual({ row: 2, field: 'label' })
    expect(fieldErrorTarget('ports.0.port_key')).toEqual({ row: 0, field: 'port_key' })
    expect(fieldErrorTarget('ports.4')).toEqual({ row: 4, field: null })
    expect(fieldErrorTarget('name')).toEqual({ row: null, field: 'name' })
    expect(fieldErrorTarget('ports')).toEqual({ row: null, field: 'ports' })
  })
})

describe('bindPortErrors', () => {
  test('ports.<i>.* を、その時点の行の key に結び付け直す。数を超える行と、上の欄は、そのまま', () => {
    const ports = [row('A'), row('B')]
    expect(
      bindPortErrors(
        {
          name: '型番か製品名の、どちらかを入れてください',
          ports: 'ポートは 100 個までです',
          'ports.1.label': 'ポートの名前は 60 文字以内で入れてください',
          'ports.0': 'ポートの形が正しくありません',
          'ports.1.port_key': 'ポートの識別子が正しくありません',
          'ports.7.shape': '形を選んでください',
        },
        ports,
      ),
    ).toEqual({
      name: '型番か製品名の、どちらかを入れてください',
      ports: 'ポートは 100 個までです',
      [rowErrorKey(ports[1].key, 'label')]: 'ポートの名前は 60 文字以内で入れてください',
      [rowErrorKey(ports[0].key)]: 'ポートの形が正しくありません',
      [rowErrorKey(ports[1].key)]: 'ポートの識別子が正しくありません',
      'ports.7.shape': '形を選んでください',
    })
  })
})
