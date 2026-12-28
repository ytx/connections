import { screen, waitFor } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { failure, json, signedIn, stubApi } from '../../test/definitions'
import { PlanHarness } from '../../test/plan'
import { furnitureOf, graphOf, roomOf } from '../../test/places'
import { renderWithProviders } from '../../test/render'
import FurnitureForm from './FurnitureForm'

// 書斎（部屋 4）は 400 × 300
const graph = () => graphOf({ rooms: [roomOf({ id: 4 })], furniture: [furnitureOf({ id: 8, room_id: 4 })] })

function renderCreate(onDone = vi.fn()) {
  const r = renderWithProviders(
    <PlanHarness roomId={4}>{({ plan, actions }) => <FurnitureForm room={plan.room} actions={actions} onDone={onDone} />}</PlanHarness>,
    { route: '/places/1/plan/4', me: signedIn },
  )
  return { ...r, onDone }
}

async function fill(r: ReturnType<typeof renderCreate>, name: string, width: string, depth: string) {
  await r.user.type(await screen.findByLabelText('家具の名前'), name)
  await r.user.type(screen.getByLabelText('幅（cm）'), width)
  await r.user.type(screen.getByLabelText('奥行き（cm）'), depth)
  await r.user.click(screen.getByRole('button', { name: '足す' }))
}

describe('FurnitureForm', () => {
  test('欄の順は、名前 → 幅 → 奥行き。名前は 1 行（ひとりで）、幅と奥行きは、次の行に 2 つで並ぶ（同じ入れ物）', async () => {
    stubApi({ 'GET /api/places/1/graph': () => json(graph()) })
    renderCreate()
    const name = await screen.findByLabelText('家具の名前')
    const [width, depth] = ['幅（cm）', '奥行き（cm）'].map((l) => screen.getByLabelText(l))
    expect(name.compareDocumentPosition(width) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(width.compareDocumentPosition(depth) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const row = width.closest('.room-form-sizes')
    expect(row).not.toBeNull()
    expect(row).toContainElement(depth)
    expect(row).not.toContainElement(name)
  })

  test('足す → 部屋の真ん中（左上の角は、真ん中 − 大きさの半分）に置いて送る', async () => {
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'POST /api/rooms/4/furniture': () => json({ furniture: furnitureOf({ id: 9, room_id: 4, name: '棚', x_cm: 140, y_cm: 125, width_cm: 120, depth_cm: 50 }) }, 201),
    })
    const r = renderCreate()
    await fill(r, ' 棚 ', '120', '50')
    await waitFor(() => expect(r.onDone).toHaveBeenCalledTimes(1))
    expect(calls.find((c) => c.key === 'POST /api/rooms/4/furniture')?.body).toEqual({ name: '棚', x_cm: 140, y_cm: 125, width_cm: 120, depth_cm: 50 })
  })

  test.each([
    ['幅が 4', '4', '50', '幅（cm）', '5 から 400 の整数（cm）で入れてください'],
    ['幅が部屋より大きい', '401', '50', '幅（cm）', '5 から 400 の整数（cm）で入れてください'],
    ['奥行きが部屋より大きい', '100', '301', '奥行き（cm）', '5 から 300 の整数（cm）で入れてください'],
    ['小数', '12.5', '50', '幅（cm）', '5 から 400 の整数（cm）で入れてください'],
  ])('%s → 送らずに、欄に文', async (_title, width, depth, label, text) => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => json(graph()) })
    const r = renderCreate()
    await fill(r, '棚', width, depth)
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(text)
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
  })

  test('名前が空 → 送らずに、欄に文', async () => {
    const calls = stubApi({ 'GET /api/places/1/graph': () => json(graph()) })
    const r = renderCreate()
    await fill(r, '  ', '100', '50')
    expect(screen.getByLabelText('家具の名前')).toHaveAccessibleDescription('名前を入れてください')
    expect(calls.map((c) => c.key)).toEqual(['GET /api/places/1/graph'])
  })

  test('サーバの「部屋の外に出ます」（x_cm）は、幅の欄に出す', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'POST /api/rooms/4/furniture': () => failure(422, 'VALIDATION', { x_cm: '部屋の外に出ます' }),
    })
    const r = renderCreate()
    await fill(r, '棚', '120', '50')
    expect(await screen.findByText('部屋の外に出ます')).toBeInTheDocument()
    expect(screen.getByLabelText('幅（cm）')).toHaveAccessibleDescription('部屋の外に出ます')
    expect(r.onDone).not.toHaveBeenCalled()
  })

  test('知らない欄の 422 は、フォームの上にまとめて出す', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'POST /api/rooms/4/furniture': () => failure(422, 'VALIDATION', { body: '知らないキーがあります' }),
    })
    const r = renderCreate()
    await fill(r, '棚', '120', '50')
    expect(await screen.findByRole('alert')).toHaveTextContent('知らないキーがあります')
  })

  test('409 は「家具は 100 個までです」', async () => {
    stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'POST /api/rooms/4/furniture': () => failure(409, 'TOO_MANY'),
    })
    const r = renderCreate()
    await fill(r, '棚', '120', '50')
    expect(await screen.findByRole('alert')).toHaveTextContent('家具は 100 個までです')
    expect(r.onDone).not.toHaveBeenCalled()
  })

  test('変える → 名前と大きさだけを送る。はみ出し（width_cm）は欄に出す', async () => {
    let n = 0
    const calls = stubApi({
      'GET /api/places/1/graph': () => json(graph()),
      'PUT /api/furniture/8': () =>
        ++n === 1 ? failure(422, 'VALIDATION', { width_cm: '部屋の外に出ます' }) : json({ furniture: furnitureOf({ id: 8, room_id: 4, name: '机', width_cm: 100 }) }),
    })
    const r = renderWithProviders(
      <PlanHarness roomId={4}>{({ plan, actions }) => <FurnitureForm room={plan.room} furniture={plan.furniture[0]} actions={actions} />}</PlanHarness>,
      { route: '/places/1/plan/4', me: signedIn },
    )
    const width = await screen.findByLabelText('幅（cm）')
    expect(width).toHaveValue('120')
    await r.user.clear(width)
    await r.user.type(width, '400')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByText('部屋の外に出ます')).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'PUT /api/furniture/8')?.body).toEqual({ name: '机', width_cm: 400, depth_cm: 60 })
    await r.user.clear(width)
    await r.user.type(width, '100')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    expect(await screen.findByText('保存しました')).toBeInTheDocument()
    expect(screen.queryByText('部屋の外に出ます')).not.toBeInTheDocument()
  })
})
