import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { placeKeys } from '../places/keys'
import { detailOf, diffResponseOf, failure, json, portOf, stubApi } from '../test/definitions'
import { BASE, renderDefModal } from '../test/defModals'
import { unloadPrevented } from '../test/unload'
import type { DiffResponse } from './types'

// 差分のモーダル（?m=def-merge:{id}&other=）。区切り 8 までのページ（/definitions/{id}/merge?other=）の確かめを移した
function renderAt(search = '?m=def-merge:1&other=9') {
  return renderDefModal(search)
}

const source = { id: 9, version: 4, latest_version: 5, has_update: true, generic: false }

const emptyDiff = (): DiffResponse['diff'] => ({
  fields: [],
  ports: { added: [], changed: [], missing: [] },
  matched: 2,
  empty: true,
})

describe('差分のモーダル', () => {
  test('自分と相手の名前。差分の 5 行に、チェックボックス。最初は、どれも選ばれていない', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ source }) }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
    })
    renderAt()
    expect(await screen.findByRole('dialog', { name: '取り込む' })).toBeInTheDocument()
    await screen.findByRole('region', { name: '項目の違い' })
    expect(screen.getByRole('link', { name: 'メーカー X-1 USB ハブ' })).toHaveAttribute('href', `${BASE}?m=def:1`)
    expect(screen.getByRole('link', { name: 'メーカー X-2 相手のハブ' })).toHaveAttribute('href', `${BASE}?m=def:9`)
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes).toHaveLength(5)
    for (const b of boxes) expect(b).not.toBeChecked()
    const fields = screen.getByRole('region', { name: '項目の違い' })
    expect(within(fields).getByRole('checkbox', { name: '製品名' })).toBeInTheDocument()
    expect(within(fields).getByRole('checkbox', { name: '幅' })).toBeInTheDocument()
    expect(fields).toHaveTextContent('12.5 cm')
    expect(within(screen.getByRole('region', { name: '相手にだけあるポート' })).getByRole('checkbox', { name: '出力 2' })).toBeInTheDocument()
    const changed = screen.getByRole('region', { name: '違いのあるポート' })
    expect(within(changed).getByRole('checkbox', { name: '入力' })).toBeInTheDocument()
    expect(changed).toHaveTextContent('USB 3.2 Gen 2')
    expect(changed).toHaveTextContent('USB4')
    const missing = screen.getByRole('region', { name: '自分にだけあるポート' })
    expect(within(missing).getByRole('checkbox', { name: '出力 1' })).toBeInTheDocument()
    expect(missing).toHaveTextContent('選ぶと、自分の定義から消えます')
    expect(screen.queryByText(/ポートの対応が取れません/)).not.toBeInTheDocument()
  })

  test('向きだけが違うポートは、向きに印。指定なしは「—」。足すポートにも向きを出す', async () => {
    const resp = diffResponseOf()
    resp.diff.ports.added = [portOf('aaaaaaaaaaaaaaaa', '出力 2', { direction: 'in' })]
    resp.diff.ports.changed = [
      {
        port_key: '0123456789abcdef',
        mine: portOf('0123456789abcdef', '入力'),
        other: portOf('0123456789abcdef', '入力', { direction: 'out' }),
      },
    ]
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ source }) }),
      'GET /api/definitions/1/diff?other=9': () => json(resp),
    })
    renderAt()
    const changed = await screen.findByRole('region', { name: '違いのあるポート' })
    const marked = changed.querySelectorAll('.changed')
    // 形は USB-C なので、向きの言葉はホストとデバイス
    expect(Array.from(marked).map((m) => m.textContent)).toEqual(['向き—', '向きホスト'])
    expect(within(changed).getByText('ホスト').tagName).toBe('STRONG')
    const added = screen.getByRole('region', { name: '相手にだけあるポート' })
    expect(added.querySelector('.changed')).toBeNull()
    expect(added).toHaveTextContent('向きデバイス')
  })

  test('製品名と、足すポートを選んで送ると、その 2 つだけで取り込み、自分の定義の内容のモーダルへ移る', async () => {
    // 取り込んだ後は、サーバの内容も新しい（内容のモーダルが開くときに取り直す）
    let merged = false
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: merged ? detailOf({ version: 4, name: '相手のハブ' }) : detailOf({ source }) }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
      'POST /api/definitions/1/merge': () => {
        merged = true
        return json({ definition: detailOf({ version: 4, name: '相手のハブ' }) })
      },
    })
    const r = renderAt()
    r.client.setQueryData(['definitions', 'mine'], [])
    r.client.setQueryData(placeKeys.graph(1), { place: { id: 1 } })
    await r.user.click(await screen.findByRole('checkbox', { name: '製品名' }))
    await r.user.click(screen.getByRole('checkbox', { name: '出力 2' }))
    expect(screen.getByRole('checkbox', { name: '製品名' })).toBeChecked()
    await r.user.click(screen.getByRole('button', { name: '選んだものを取り込む' }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:1`))
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 相手のハブ' })).toBeInTheDocument()
    const posts = calls.filter((c) => c.key === 'POST /api/definitions/1/merge')
    expect(posts).toHaveLength(1)
    expect(posts[0].body).toEqual({
      version: 3,
      other_id: 9,
      other_version: 5,
      fields: ['name'],
      add_ports: ['aaaaaaaaaaaaaaaa'],
      update_ports: [],
      remove_ports: [],
    })
    // 一覧と後ろの図は取り直す。内容は応答で書き換える
    expect(r.client.getQueryState(['definitions', 'mine'])?.isInvalidated).toBe(true)
    expect(r.client.getQueryState(placeKeys.graph(1))?.isInvalidated).toBe(true)
    expect(r.client.getQueryData(['definitions', 'detail', 1])).toMatchObject({ version: 4, name: '相手のハブ' })
  })

  test('「すべて選ぶ」と「すべて外す」', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('button', { name: 'すべて選ぶ' }))
    for (const b of screen.getAllByRole('checkbox')) expect(b).toBeChecked()
    await r.user.click(screen.getByRole('button', { name: 'すべて外す' }))
    for (const b of screen.getAllByRole('checkbox')) expect(b).not.toBeChecked()
  })

  test('結線で使っているポートは、チェックボックスを押せず、「結線で使っています」', async () => {
    const resp = diffResponseOf()
    resp.diff.ports.missing = [{ port: portOf('fedcba9876543210', '出力 1'), in_use: true }]
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(resp),
    })
    const r = renderAt()
    const box = await screen.findByRole('checkbox', { name: '出力 1' })
    expect(box).toBeDisabled()
    expect(screen.getByRole('region', { name: '自分にだけあるポート' })).toHaveTextContent('結線で使っています')
    // 「結線で使っています」は、チェックボックスの説明として読まれる
    expect(box).toHaveAccessibleDescription('結線で使っています')
    await r.user.click(screen.getByRole('button', { name: 'すべて選ぶ' }))
    expect(box).not.toBeChecked()
  })

  test('使っていないポートのチェックボックスには、説明を結び付けない', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
    })
    renderAt()
    const box = await screen.findByRole('checkbox', { name: '出力 1' })
    expect(box).not.toHaveAttribute('aria-describedby')
    expect(box).toHaveAccessibleDescription('')
  })

  test('取り込みが 409 PORT_IN_USE なら、その文', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
      'POST /api/definitions/1/merge': () => failure(409, 'PORT_IN_USE'),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('checkbox', { name: '出力 1' }))
    await r.user.click(screen.getByRole('button', { name: '選んだものを取り込む' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('結線で使っているポートは消せません')
  })

  test('製品名が空の定義は、名前のリンクが「メーカー 型番」', async () => {
    const resp = diffResponseOf()
    resp.other = { ...resp.other, name: '' }
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ name: '' }) }),
      'GET /api/definitions/1/diff?other=9': () => json(resp),
    })
    renderAt()
    expect(await screen.findByRole('link', { name: 'メーカー X-1' })).toHaveAttribute('href', `${BASE}?m=def:1`)
    expect(screen.getByRole('link', { name: 'メーカー X-2' })).toHaveAttribute('href', `${BASE}?m=def:9`)
  })

  test('取り込みが 409 KIND_IN_USE なら、読める文', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
      'POST /api/definitions/1/merge': () => failure(409, 'KIND_IN_USE'),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('checkbox', { name: '製品名' }))
    await r.user.click(screen.getByRole('button', { name: '選んだものを取り込む' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません',
    )
  })

  test('対応の取れたポートが 0 で、両方にポートがあれば、その旨の文', async () => {
    const resp = diffResponseOf()
    resp.diff.ports.changed = []
    resp.diff.matched = 0
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(resp),
    })
    renderAt()
    expect(
      await screen.findByText(
        'ポートの対応が取れません。別の製品の定義かもしれません。ポートは、すべて『相手にだけあるポート』と『自分にだけあるポート』として出ます',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '違いのあるポート' })).not.toBeInTheDocument()
  })

  test('差分が空なら「違いは、ありません」。取り込み元で更新の印があれば「確認済みにする」で、何も選ばずに送る', async () => {
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ source }) }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf({ diff: emptyDiff() })),
      'POST /api/definitions/1/merge': () => json({ definition: detailOf({ source: { ...source, version: 5, has_update: false, generic: false } }) }),
    })
    const r = renderAt()
    expect(await screen.findByText('違いは、ありません')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '選んだものを取り込む' })).not.toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '確認済みにする' }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:1`))
    expect(calls.find((c) => c.key === 'POST /api/definitions/1/merge')?.body).toEqual({
      version: 3,
      other_id: 9,
      other_version: 5,
      fields: [],
      add_ports: [],
      update_ports: [],
      remove_ports: [],
    })
  })

  test('差分が空でも、取り込み元でないか、更新の印が無ければ、「確認済みにする」は出ない', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ source: { ...source, has_update: false, generic: false } }) }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf({ diff: emptyDiff() })),
    })
    renderAt()
    expect(await screen.findByText('違いは、ありません')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '確認済みにする' })).not.toBeInTheDocument()
  })

  test('409 OTHER_CHANGED なら、文と「差分を読み込み直す」。読み込み直すと、選択は外れる', async () => {
    let diffCalls = 0
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => {
        diffCalls++
        return json(diffResponseOf())
      },
      'POST /api/definitions/1/merge': () => failure(409, 'OTHER_CHANGED'),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('checkbox', { name: '製品名' }))
    await r.user.click(screen.getByRole('button', { name: '選んだものを取り込む' }))
    expect(await screen.findByText('相手の定義が、いま変更されました。差分を見直してください')).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def-merge:1&other=9`)
    await r.user.click(screen.getByRole('button', { name: '差分を読み込み直す' }))
    await screen.findByRole('button', { name: '選んだものを取り込む' })
    expect(screen.queryByText('相手の定義が、いま変更されました。差分を見直してください')).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '製品名' })).not.toBeChecked()
    expect(diffCalls).toBe(2)
  })

  test('「選んだものを取り込む」を続けて 2 回押しても、送るのは 1 回', async () => {
    let finish!: (r: Response) => void
    const calls = stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
      'POST /api/definitions/1/merge': () => new Promise<Response>((res) => (finish = res)),
    })
    const r = renderAt()
    const button = await screen.findByRole('button', { name: '選んだものを取り込む' })
    // 描き直しを待たずに、続けて 2 回
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'))
    expect(calls.filter((c) => c.key === 'POST /api/definitions/1/merge')).toHaveLength(1)
    finish(json({ definition: detailOf({ version: 4 }) }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:1`))
    expect(calls.filter((c) => c.key === 'POST /api/definitions/1/merge')).toHaveLength(1)
  })

  test('「差分を読み込み直す」を押してから新しい差分が届くまで、選ぶ操作と送る操作は無効。届いた後は、何も選ばれていない', async () => {
    let diffCalls = 0
    let finish!: (r: Response) => void
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => {
        diffCalls++
        if (diffCalls === 1) return json(diffResponseOf())
        return new Promise<Response>((res) => (finish = res))
      },
      'POST /api/definitions/1/merge': () => failure(409, 'OTHER_CHANGED'),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('checkbox', { name: '製品名' }))
    await r.user.click(screen.getByRole('button', { name: '選んだものを取り込む' }))
    await r.user.click(await screen.findByRole('button', { name: '差分を読み込み直す' }))
    // 取り直しの間は、古い差分が出ていても、選べず、送れない
    await waitFor(() => expect(diffCalls).toBe(2))
    await waitFor(() => expect(screen.getByRole('button', { name: '選んだものを取り込む' })).toBeDisabled())
    for (const b of screen.getAllByRole('checkbox')) expect(b).toBeDisabled()
    expect(screen.getByRole('button', { name: 'すべて選ぶ' })).toBeDisabled()

    finish(json(diffResponseOf()))
    await waitFor(() => expect(screen.getByRole('button', { name: '選んだものを取り込む' })).toBeEnabled())
    expect(screen.getByRole('button', { name: 'すべて選ぶ' })).toBeEnabled()
    for (const b of screen.getAllByRole('checkbox')) {
      expect(b).toBeEnabled()
      expect(b).not.toBeChecked()
    }
  })

  test('409 VERSION_CONFLICT でも、文と「差分を読み込み直す」', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
      'POST /api/definitions/1/merge': () => failure(409, 'VERSION_CONFLICT'),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('button', { name: '選んだものを取り込む' }))
    expect(await screen.findByText('ほかの画面で、この定義が変更されています。読み込み直してください')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '差分を読み込み直す' })).toBeInTheDocument()
  })

  test('422 VALIDATION なら、文に加えて、欄ごとの理由を下に並べる', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
      'POST /api/definitions/1/merge': () => failure(422, 'VALIDATION', { ports: 'ポートは 100 個までです' }),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('button', { name: '選んだものを取り込む' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('入力を確かめてください')
    expect(within(alert).getByText('ポートは 100 個までです')).toBeInTheDocument()
  })

  test('other が無い、または数字でなければ、問い合わせずに「相手の定義が、指定されていません」と自分の定義へのリンク', async () => {
    for (const search of ['?m=def-merge:1', '?m=def-merge:1&other=abc']) {
      const calls = stubApi({})
      const r = renderAt(search)
      expect(await screen.findByText('相手の定義が、指定されていません')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: '自分の定義へ' })).toHaveAttribute('href', `${BASE}?m=def:1`)
      expect(calls).toHaveLength(0)
      r.unmount()
    }
  })

  test('自分の定義が無ければ「見つかりません」', async () => {
    stubApi({
      'GET /api/definitions/1': () => failure(404, 'NOT_FOUND'),
      'GET /api/definitions/1/diff?other=9': () => failure(404, 'NOT_FOUND'),
    })
    renderAt()
    expect(await screen.findByRole('dialog', { name: '定義が見つかりません' })).toBeInTheDocument()
  })

  test('相手の定義が無く（差分が 404）、自分の定義は読めていれば、その旨の文と、自分の定義へのリンク', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => failure(404, 'NOT_FOUND'),
    })
    renderAt()
    expect(await screen.findByText('相手の定義が見つかりません。消されたか、見られなくなりました')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '自分の定義へ' })).toHaveAttribute('href', `${BASE}?m=def:1`)
    expect(screen.queryByRole('dialog', { name: '定義が見つかりません' })).not.toBeInTheDocument()
  })

  test('ほかの人の定義には取り込めないので、その定義の内容のモーダルへ置き換える', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf({ mine: false }) }),
      'GET /api/definitions/1/diff?other=9': () => failure(403, 'FORBIDDEN'),
    })
    const r = renderAt()
    expect(await screen.findByRole('dialog', { name: 'メーカー X-1 USB ハブ' })).toBeInTheDocument()
    expect(r.path()).toBe(`${BASE}?m=def:1`)
  })

  test('選び方を変えたまま閉じようとすると、確かめる。何も選んでいなければ、確かめずに閉じる', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('checkbox', { name: '製品名' }))
    await r.user.keyboard('{Escape}')
    expect(screen.getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '書き続ける' }))
    await r.user.click(screen.getByRole('checkbox', { name: '製品名' }))
    await r.user.keyboard('{Escape}')
    expect(r.path()).toBe(BASE)
  })

  test('選び方を変えている間は、読み込み直し・タブを閉じるときに、ブラウザの確かめを求める', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
    })
    const r = renderAt()
    const box = await screen.findByRole('checkbox', { name: '製品名' })
    expect(unloadPrevented()).toBe(false)
    await r.user.click(box)
    expect(unloadPrevented()).toBe(true)
    await r.user.click(box)
    expect(unloadPrevented()).toBe(false)
  })

  test('「やめる」と名前のリンクは、内容のモーダルへ（選び方を変えていれば確かめる）', async () => {
    stubApi({
      'GET /api/definitions/1': () => json({ definition: detailOf() }),
      'GET /api/definitions/1/diff?other=9': () => json(diffResponseOf()),
    })
    const r = renderAt()
    await r.user.click(await screen.findByRole('checkbox', { name: '製品名' }))
    await r.user.click(screen.getByRole('link', { name: 'メーカー X-2 相手のハブ' }))
    expect(screen.getByText('書きかけがあります。閉じますか')).toBeInTheDocument()
    await r.user.click(screen.getByRole('button', { name: '書き続ける' }))
    expect(r.path()).toBe(`${BASE}?m=def-merge:1&other=9`)
    await r.user.click(screen.getByRole('button', { name: 'やめる' }))
    await r.user.click(screen.getByRole('button', { name: '書きかけを捨てて閉じる' }))
    await waitFor(() => expect(r.path()).toBe(`${BASE}?m=def:1`))
  })
})
