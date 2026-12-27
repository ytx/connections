import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { detailOf, failure, json, stubApi } from '../test/definitions'
import { renderDefModal } from '../test/defModals'
import type { Detail } from './types'

// 定義の内容のモーダルの「公開」の節（区切り 11。設計書 5.16「定義の公開」）
const NOTE = 'メモとリンクも、ほかの人に見えます。確認のために、内容を Anthropic の Claude に送ります'

const section = () => screen.getByRole('region', { name: '公開' })

async function open(d: Detail, handlers: Parameters<typeof stubApi>[0] = {}) {
  const calls = stubApi({ 'GET /api/definitions/1': () => json({ definition: d }), ...handlers })
  const r = renderDefModal('?m=def:1')
  await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })
  return { ...r, calls }
}

const withState = (state: NonNullable<Detail['publish']>['state'], reason: string | null = null, over: Partial<Detail> = {}) =>
  detailOf({ publish: { state, reason }, ...over })

describe('定義の公開の節', () => {
  test('公開していない：文と「みんなに公開する」と、その下の小さな文', async () => {
    await open(withState('private'))
    expect(within(section()).getByText('公開していません')).toBeInTheDocument()
    const button = within(section()).getByRole('button', { name: 'みんなに公開する' })
    expect(button).toHaveAccessibleDescription(NOTE)
    expect(within(section()).getByText(NOTE)).toHaveClass('small')
    expect(within(section()).queryByRole('button', { name: '公開をやめる' })).not.toBeInTheDocument()
  })

  test.each([
    ['pending', '確認を待っています'],
    ['published', '公開中です'],
    ['held', '管理者が確認します'],
  ] as const)('%s：「%s」と「公開をやめる」', async (state, text) => {
    await open(withState(state, state === 'held' ? 'Claude の理由' : null))
    expect(within(section()).getByText(text)).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: '公開をやめる' })).toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: 'みんなに公開する' })).not.toBeInTheDocument()
    // 人が見る、の理由は、持ち主には出さない（管理者が決めるまでの途中の答え）
    expect(within(section()).queryByText(/Claude の理由/)).not.toBeInTheDocument()
  })

  test('公開しない：理由と、直すと申し込める、の文。ボタンは出さない', async () => {
    await open(withState('rejected', '宣伝の文があります'))
    expect(within(section()).getByText('公開されませんでした：宣伝の文があります')).toBeInTheDocument()
    expect(within(section()).getByText('内容を直すと、もう一度、公開を申し込めます')).toBeInTheDocument()
    expect(within(section()).queryByRole('button')).not.toBeInTheDocument()
  })

  test('公開しない（理由なし）は「公開されませんでした」', async () => {
    await open(withState('rejected', null))
    expect(within(section()).getByText('公開されませんでした')).toBeInTheDocument()
  })

  test('「みんなに公開する」を押すと送り、応答の状態を出す。一覧（「足す」）も取り直す', async () => {
    const r = await open(withState('private'), {
      'POST /api/definitions/1/publish': () => json({ definition: withState('pending') }),
      'GET /api/definitions': () => json({ definitions: [] }),
    })
    // 一覧を、すでに読んだ形にする（取り直されるかを見る）
    r.client.setQueryData(['definitions', 'mine'], [])
    await r.user.click(within(section()).getByRole('button', { name: 'みんなに公開する' }))
    expect(await within(section()).findByText('確認を待っています')).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: '公開をやめる' })).toBeInTheDocument()
    expect(r.calls.filter((c) => c.key === 'POST /api/definitions/1/publish')).toHaveLength(1)
    expect(r.client.getQueryState(['definitions', 'mine'])?.isInvalidated).toBe(true)
    // 押したことを、読み上げにも知らせる
    expect(within(section()).getByRole('status')).toHaveTextContent('公開を申し込みました')
  })

  test('「公開をやめる」を押すと送り、公開していない、に戻る', async () => {
    const r = await open(withState('published'), {
      'DELETE /api/definitions/1/publish': () => json({ definition: withState('private') }),
    })
    await r.user.click(within(section()).getByRole('button', { name: '公開をやめる' }))
    expect(await within(section()).findByText('公開していません')).toBeInTheDocument()
    expect(within(section()).getByRole('status')).toHaveTextContent('公開をやめました')
  })

  test('取り込んだまま変えていない写し（取り込み元が見える）：ボタンを出さずに、その文', async () => {
    const source = { id: 9, version: 2, latest_version: 2, has_update: false, generic: false }
    await open(withState('private', null, { version: 1, source }))
    expect(within(section()).getByText('取り込み元と同じ内容です。変えてから、公開できます')).toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: 'みんなに公開する' })).not.toBeInTheDocument()
  })

  test('取り込んでから直した写し（版番号が 2 以上）は、公開できる', async () => {
    const source = { id: 9, version: 2, latest_version: 2, has_update: false, generic: false }
    await open(withState('private', null, { version: 2, source }))
    expect(within(section()).getByRole('button', { name: 'みんなに公開する' })).toBeInTheDocument()
  })

  test('前もって見分けられない写し（取り込み元が見えない）は、押した後の 409 で、ボタンを、その文に替える', async () => {
    const r = await open(withState('private', null, { version: 1 }), {
      'POST /api/definitions/1/publish': () => failure(409, 'SAME_AS_SOURCE'),
    })
    await r.user.click(within(section()).getByRole('button', { name: 'みんなに公開する' }))
    expect(await within(section()).findByText('取り込み元と同じ内容です。変えてから、公開できます')).toBeInTheDocument()
    expect(within(section()).queryByRole('button', { name: 'みんなに公開する' })).not.toBeInTheDocument()
  })

  test('ほかの誤りは、文で知らせる。定義を読み直す', async () => {
    let reads = 0
    const r = await open(withState('private'), {
      'GET /api/definitions/1': () => {
        reads += 1
        return json({ definition: reads === 1 ? withState('private') : withState('rejected', '宣伝の文があります') })
      },
      'POST /api/definitions/1/publish': () => failure(409, 'REJECTED_UNCHANGED'),
    })
    await r.user.click(within(section()).getByRole('button', { name: 'みんなに公開する' }))
    expect(await within(section()).findByRole('alert')).toHaveTextContent('内容を直してから、もう一度、公開を申し込めます')
    await waitFor(() => expect(within(section()).getByText('公開されませんでした：宣伝の文があります')).toBeInTheDocument())
  })

  test('送っている間は、もう 1 回は送らない', async () => {
    let resolve: (r: Response) => void = () => {}
    const r = await open(withState('private'), {
      'POST /api/definitions/1/publish': () => new Promise<Response>((res) => (resolve = res)),
    })
    const button = within(section()).getByRole('button', { name: 'みんなに公開する' })
    await r.user.click(button)
    await r.user.click(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(r.calls.filter((c) => c.key === 'POST /api/definitions/1/publish')).toHaveLength(1)
    resolve(json({ definition: withState('pending') }))
    expect(await within(section()).findByText('確認を待っています')).toBeInTheDocument()
  })

  test('ほかの人の定義には、節を出さない', async () => {
    await open(detailOf({ mine: false }))
    expect(screen.queryByRole('region', { name: '公開' })).not.toBeInTheDocument()
  })

  test('汎用の定義には、節を出さない', async () => {
    await open(withState('published', null, { generic: true, mine: true }))
    expect(screen.queryByRole('region', { name: '公開' })).not.toBeInTheDocument()
  })

  test.each([
    ['published', 'pending', '確認を待っています', '公開をやめる'],
    ['rejected', 'private', '公開していません', 'みんなに公開する'],
  ] as const)('画面で中身を直して保存すると、公開の節が応答の状態になる（%s → %s）', async (from, to, text, button) => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: withState(from, from === 'rejected' ? '宣伝の文があります' : null) }),
      'PUT /api/definitions/1': () => json({ definition: withState(to, null, { version: 4, name: '直したハブ' }) }),
    })
    const r = renderDefModal('?m=def-edit:1')
    const name = await screen.findByLabelText('製品名')
    await r.user.clear(name)
    await r.user.type(name, '直したハブ')
    await r.user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('dialog', { name: 'メーカー X-1 直したハブ' })
    expect(within(section()).getByText(text)).toBeInTheDocument()
    expect(within(section()).getByRole('button', { name: button })).toBeInTheDocument()
    expect(within(section()).queryByText(/公開されませんでした/)).not.toBeInTheDocument()
  })

  test('節の見出しの id は、部品ごとに作る（決め打ちの id を使わない）', async () => {
    await open(withState('private'))
    const heading = within(section()).getByRole('heading', { name: '公開' })
    expect(heading.id).not.toBe('def-publish-heading')
    expect(section()).toHaveAttribute('aria-labelledby', heading.id)
  })
})
