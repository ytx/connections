import { act, render } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { describe, expect, test } from 'vitest'
import { isStacked, lastStackedFrom, useModalStack } from './modalStack'
import { carryModal, formatModal, parseModal, useModal, withoutModal, type ModalState } from './useModal'

describe('parseModal', () => {
  test.each<[string, ModalState]>([
    ['places', { kind: 'places' }],
    ['settings', { kind: 'settings' }],
    ['def-new', { kind: 'def-new' }],
    ['def:12', { kind: 'def', id: 12 }],
    ['def-edit:3', { kind: 'def-edit', id: 3 }],
    ['def-merge:45', { kind: 'def-merge', id: 45 }],
    ['manage', { kind: 'manage' }],
    ['defs', { kind: 'defs' }],
  ])('%s を読む', (value, state) => {
    expect(parseModal(value)).toEqual(state)
    expect(formatModal(state)).toBe(value)
  })

  test.each([
    null,
    '',
    'xyz',
    'def',
    'def:',
    'def:abc',
    'def:0',
    'def:-1',
    'def:1e3',
    'def:1.5',
    'def:012',
    'def: 1',
    'def:99999999999999999999',
    'settings:1',
    'def-new:1',
    'manage:1',
    'Manage',
    'Settings',
    'defs:1',
    'Defs',
  ])('%s は知らない値（null）', (value) => {
    expect(parseModal(value)).toBeNull()
  })
})

type Probe = { modal: ReturnType<typeof useModal>; stack: ReturnType<typeof useModalStack>; path: string; state: unknown; key: string; navigate: ReturnType<typeof useNavigate> }

function setup(entries: string[]) {
  const probe = {} as Probe
  function Harness() {
    probe.modal = useModal()
    probe.stack = useModalStack()
    const loc = useLocation()
    probe.path = loc.pathname + loc.search
    probe.state = loc.state
    probe.key = loc.key
    probe.navigate = useNavigate()
    return null
  }
  render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Harness />
    </MemoryRouter>,
  )
  return probe
}

describe('carryModal', () => {
  test('search の ?m= を、行き先に付ける（ほかの検索の値は行き先のもの）', () => {
    expect(carryModal('/places/1/diagrams/2', '?m=settings')).toBe('/places/1/diagrams/2?m=settings')
    expect(carryModal('/places/1?only=usb', '?only=video&m=def:12')).toBe('/places/1?only=usb&m=def:12')
  })

  test('?m= が無い・読めないときは、行き先のまま', () => {
    expect(carryModal('/places/1', '')).toBe('/places/1')
    expect(carryModal('/places/1', '?only=usb')).toBe('/places/1')
    expect(carryModal('/places/1', '?m=nothing')).toBe('/places/1')
  })

  test('leaveManage なら、管理のモーダル（manage）は運ばない。ほかのモーダルは運ぶ', () => {
    expect(carryModal('/places/1/diagrams/2', '?m=manage', { leaveManage: true })).toBe('/places/1/diagrams/2')
    expect(carryModal('/places/1/diagrams/2', '?m=manage')).toBe('/places/1/diagrams/2?m=manage')
    expect(carryModal('/places/1/diagrams/2', '?m=places', { leaveManage: true })).toBe('/places/1/diagrams/2?m=places')
  })

  test('行き先の # は残す', () => {
    expect(carryModal('/places/1#x', '?m=settings')).toBe('/places/1?m=settings#x')
    expect(carryModal('/places/1?only=usb#x', '?m=places')).toBe('/places/1?only=usb&m=places#x')
  })

  test('行き先に ?m= があれば、そちらを残す', () => {
    expect(carryModal('/places/1?m=places', '?m=settings')).toBe('/places/1?m=places')
  })

  test('差分のモーダル（def-merge）は、相手の指定（other）も付ける。ほかのモーダルでは付けない', () => {
    expect(carryModal('/places/1', '?m=def-merge:3&other=9')).toBe('/places/1?m=def-merge:3&other=9')
    expect(carryModal('/places/1', '?m=def:3&other=9')).toBe('/places/1?m=def:3')
  })
})

describe('useModal', () => {
  test('?m=def:12 → { kind: def, id: 12 }。ほかの値は残る', () => {
    const p = setup(['/places/1?only=usb&m=def:12'])
    expect(p.modal.current).toEqual({ kind: 'def', id: 12 })
    expect(p.path).toBe('/places/1?only=usb&m=def:12')
  })

  test.each(['def:abc', 'xyz', 'def:-1'])('?m=%s は null で、?m= が外れる（?only= は残る。履歴は足さない）', (m) => {
    const p = setup(['/before', `/places/1?only=usb&m=${m}`])
    expect(p.modal.current).toBeNull()
    expect(p.path).toBe('/places/1?only=usb')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('open({kind:manage}) で ?m=manage。?m=manage を読むと { kind: manage }（?only= は残る）', () => {
    const p = setup(['/places/1/diagrams/2?only=usb'])
    act(() => p.modal.open({ kind: 'manage' }))
    expect(p.path).toBe('/places/1/diagrams/2?only=usb&m=manage')
    expect(p.modal.current).toEqual({ kind: 'manage' })
    const q = setup(['/places/1/plan/4?m=manage'])
    expect(q.modal.current).toEqual({ kind: 'manage' })
    expect(q.path).toBe('/places/1/plan/4?m=manage')
  })

  test('?m= が無ければ null', () => {
    const p = setup(['/places/1?only=usb'])
    expect(p.modal.current).toBeNull()
    expect(p.path).toBe('/places/1?only=usb')
  })

  test('hrefFor は、いまの道に ?m= を足す（ほかの値は残す。: はそのまま）', () => {
    const p = setup(['/places/1?only=usb'])
    expect(p.modal.hrefFor({ kind: 'def-edit', id: 7 })).toBe('/places/1?only=usb&m=def-edit:7')
    expect(p.modal.hrefFor({ kind: 'settings' })).toBe('/places/1?only=usb&m=settings')
  })

  test('open は履歴を 1 つ足す（戻ると閉じる）。?only= は残る', () => {
    const p = setup(['/places/1?only=usb'])
    act(() => p.modal.open({ kind: 'settings' }))
    expect(p.path).toBe('/places/1?only=usb&m=settings')
    expect(p.modal.current).toEqual({ kind: 'settings' })
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/places/1?only=usb')
    expect(p.modal.current).toBeNull()
  })

  test('open で開いたものを close すると、開く前に戻る（履歴を足さない）', () => {
    const p = setup(['/before', '/places/1?only=usb'])
    act(() => p.modal.open({ kind: 'settings' }))
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1?only=usb')
    expect(p.modal.current).toBeNull()
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('URL で直接開いたものを close すると、?m= を外した URL に replace（前の頁へ戻らない）', () => {
    const p = setup(['/before', '/places/1?only=usb&m=settings'])
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1?only=usb')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('開いているときの open は、置き換える（2 つ重ねない）。閉じると、最初に開く前に戻る', () => {
    const p = setup(['/before', '/places/1'])
    act(() => p.modal.open({ kind: 'def', id: 3 }))
    act(() => p.modal.open({ kind: 'def-edit', id: 3 }))
    expect(p.path).toBe('/places/1?m=def-edit:3')
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('close を続けて 2 度呼んでも、履歴は 1 つだけ戻る（戻り終わる前の 2 度目は無視）', () => {
    const p = setup(['/elsewhere', '/before', '/places/1'])
    act(() => p.modal.open({ kind: 'settings' }))
    const { close } = p.modal
    act(() => {
      close()
      close()
    })
    expect(p.path).toBe('/places/1')
    // 戻り終わった後の open と close は、また効く
    act(() => p.modal.open({ kind: 'settings' }))
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('leaveTo：open で開いたものは、モーダルの履歴を、行き先で置き換える（1 度の移動。「戻る」で、開く前の頁へ）', () => {
    const p = setup(['/before', '/places/1/diagrams/3?only=usb'])
    act(() => p.modal.open({ kind: 'places' }))
    act(() => p.modal.leaveTo('/places/2'))
    expect(p.path).toBe('/places/2')
    expect(p.modal.current).toBeNull()
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/places/1/diagrams/3?only=usb')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('leaveTo：URL で直接開いたものは、行き先を足す（「戻る」で、モーダルを開いた頁へ）', () => {
    const p = setup(['/before', '/places/1?m=places'])
    act(() => p.modal.leaveTo('/places/2'))
    expect(p.path).toBe('/places/2')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/places/1?m=places')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('leaveTo の後、移り終わる前の close は無視する（2 つ戻らない）', () => {
    const p = setup(['/elsewhere', '/before', '/places/1'])
    act(() => p.modal.open({ kind: 'places' }))
    const { leaveTo, close } = p.modal
    act(() => {
      leaveTo('/places/2')
      close()
    })
    expect(p.path).toBe('/places/2')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/places/1')
  })

  test('moveBehind：モーダルを開いたまま、後ろの頁を置き換える。後の close は、?m= を外して置き換える（消えた頁へ戻らない）', () => {
    const p = setup(['/before', '/places/1/diagrams/3'])
    act(() => p.modal.open({ kind: 'places' }))
    act(() => p.modal.moveBehind('/places/2'))
    expect(p.path).toBe('/places/2?m=places')
    expect(p.modal.current).toEqual({ kind: 'places' })
    act(() => p.modal.close())
    expect(p.path).toBe('/places/2')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/places/1/diagrams/3')
  })
})

describe('useModal：モーダルへ渡す値（履歴の state。URL には入れない）', () => {
  test('open の 3 つ目の引数を、履歴の state に足す。開いているときの open と swap は、いまの state に足す（開いた印は残す）。close 1 度で開く前に戻る', () => {
    const p = setup(['/before', '/places/1'])
    act(() => p.modal.open({ kind: 'def-new' }, undefined, { DRAFT: 1 }))
    expect(p.path).toBe('/places/1?m=def-new')
    expect(p.state).toEqual({ cxModal: true, DRAFT: 1 })
    act(() => p.modal.swap({ kind: 'def', id: 5 }, undefined, { NOTE: 'x' }))
    expect(p.path).toBe('/places/1?m=def:5')
    expect(p.state).toEqual({ cxModal: true, DRAFT: 1, NOTE: 'x' })
    act(() => p.modal.open({ kind: 'def-new' }, undefined, { DRAFT: 2 }))
    expect(p.state).toEqual({ cxModal: true, DRAFT: 2, NOTE: 'x' })
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1')
  })
})

describe('useModal の swap（モーダルからモーダルへ）', () => {
  test('swap は ?m= を置き換える（履歴を足さない。印は残す）。何度 swap しても、close 1 度で開く前に戻る', () => {
    const p = setup(['/before', '/places/1?only=usb'])
    act(() => p.modal.open({ kind: 'def', id: 3 }))
    act(() => p.modal.swap({ kind: 'def-edit', id: 3 }))
    expect(p.path).toBe('/places/1?only=usb&m=def-edit:3')
    act(() => p.modal.swap({ kind: 'def', id: 3 }))
    act(() => p.modal.swap({ kind: 'def-merge', id: 3 }, { other: 9 }))
    expect(p.path).toBe('/places/1?only=usb&m=def-merge:3&other=9')
    act(() => p.modal.swap({ kind: 'def', id: 3 }))
    // 差分の相手の指定は、差分のモーダルを離れると外す
    expect(p.path).toBe('/places/1?only=usb&m=def:3')
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1?only=usb')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('URL で直接開いたモーダルからの swap も、履歴を足さない（close は ?m= と other を外して置き換える）', () => {
    const p = setup(['/before', '/places/1?m=def:3'])
    act(() => p.modal.swap({ kind: 'def-merge', id: 3 }, { other: 9 }))
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('close を送った後、移り終わる前の swap は無視する（閉じたモーダルを開き直さない）', () => {
    const p = setup(['/before', '/places/1'])
    act(() => p.modal.open({ kind: 'def', id: 3 }))
    const { close, swap } = p.modal
    act(() => {
      close()
      swap({ kind: 'def-edit', id: 3 })
    })
    expect(p.path).toBe('/places/1')
    expect(p.modal.current).toBeNull()
  })

  test('swap の後の close は効く（swap は close の見張りに入らない）', () => {
    const p = setup(['/before', '/places/1'])
    act(() => p.modal.open({ kind: 'def-edit', id: 3 }))
    const { swap, close } = p.modal
    act(() => {
      swap({ kind: 'def', id: 3 })
      close()
    })
    expect(p.path).toBe('/places/1')
  })

  test('hrefFor と open にも、差分の相手を渡せる', () => {
    const p = setup(['/places/1'])
    expect(p.modal.hrefFor({ kind: 'def-merge', id: 3 }, { other: 9 })).toBe('/places/1?m=def-merge:3&other=9')
    act(() => p.modal.open({ kind: 'def-merge', id: 3 }, { other: 9 }))
    expect(p.path).toBe('/places/1?m=def-merge:3&other=9')
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1')
  })
})

describe('useModal の stack（モーダルの上にモーダルを積む）', () => {
  test('定義の一覧（defs）から stack で定義を開くと、履歴を 1 つ足し、積んだ印が付く。swap しても印は残る。close 1 度で defs に戻り、もう 1 度で開く前に戻る', () => {
    const p = setup(['/before', '/places/1?only=usb'])
    act(() => p.modal.open({ kind: 'defs' }))
    const defsState = p.state
    expect(isStacked(p.state)).toBe(false)
    act(() => p.stack({ kind: 'def', id: 3 }))
    expect(p.path).toBe('/places/1?only=usb&m=def:3')
    expect(isStacked(p.state)).toBe(true)
    act(() => p.modal.swap({ kind: 'def-edit', id: 3 }))
    expect(p.path).toBe('/places/1?only=usb&m=def-edit:3')
    expect(isStacked(p.state)).toBe(true)
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1?only=usb&m=defs')
    expect(p.state).toEqual(defsState)
    act(() => p.modal.close())
    expect(p.path).toBe('/places/1?only=usb')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/before')
  })

  test('「戻る」でも、下のモーダル（defs）に戻る', () => {
    const p = setup(['/places/1'])
    act(() => p.modal.open({ kind: 'defs' }))
    act(() => p.stack({ kind: 'def-new' }))
    expect(p.path).toBe('/places/1?m=def-new')
    act(() => void p.navigate(-1))
    expect(p.path).toBe('/places/1?m=defs')
    expect(p.modal.current).toEqual({ kind: 'defs' })
  })

  test('lastStackedFrom は、積んだときの下の履歴の key。モーダルが無いところからの stack は、open と同じ（印は付けず、key も残さない）', () => {
    const p = setup(['/places/1'])
    act(() => p.stack({ kind: 'def', id: 3 }))
    expect(isStacked(p.state)).toBe(false)
    expect(lastStackedFrom()).toBeNull()
    act(() => p.modal.close())
    act(() => p.modal.open({ kind: 'defs' }))
    const defsKey = p.key
    act(() => p.stack({ kind: 'def', id: 3 }))
    expect(lastStackedFrom()).toBe(defsKey)
  })

  test('close を送った後、移り終わる前の stack は無視する', () => {
    const p = setup(['/before', '/places/1'])
    act(() => p.modal.open({ kind: 'defs' }))
    act(() => {
      p.modal.close()
      p.stack({ kind: 'def', id: 3 })
    })
    expect(p.path).toBe('/places/1')
  })
})

describe('useModal（moveBehind の直後）', () => {
  test('moveBehind の後、移り終わる前（古い location）の close は無視する（1 つ戻って、消えた頁へ着かない）', () => {
    const p = setup(['/before', '/places/1/diagrams/3'])
    act(() => p.modal.open({ kind: 'places' }))
    const { moveBehind, close } = p.modal
    act(() => {
      moveBehind('/places/2')
      close()
    })
    expect(p.path).toBe('/places/2?m=places')
    // 移り終わった後の close は効く
    act(() => p.modal.close())
    expect(p.path).toBe('/places/2')
  })
})

describe('withoutModal', () => {
  test('?m= だけを外す（ほかの値と # は残す）', () => {
    expect(withoutModal({ pathname: '/places/1', search: '?only=usb&m=settings', hash: '#x' })).toBe('/places/1?only=usb#x')
    expect(withoutModal({ pathname: '/places', search: '?m=settings', hash: '' })).toBe('/places')
  })
})
