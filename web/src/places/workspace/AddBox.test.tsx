import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { catalogSearch, definitionKeys } from '../../definitions/api'
import type { Summary } from '../../definitions/types'
import { failure, json, signedIn, stubApi, summaryOf } from '../../test/definitions'
import { renderWithProviders } from '../../test/render'
import type { Outcome } from '../outcome'
import type { DefinitionPick } from '../types'
import AddBox, { ASKING_TEXT, PRIVACY_TEXT } from './AddBox'
import { announcePlaced } from '../../app/placeTarget'
import type { Me } from '../../api/session'
import { useMe } from '../../app/useMe'
import { useCreateDefinition } from '../../definitions/draft'

const mine = [
  summaryOf({ id: 1, kind: 'device', maker: 'Anker', model: 'A8381', name: 'USB ハブ', port_count: 4 }),
  summaryOf({ id: 2, kind: 'cable', maker: '', model: '', name: 'HDMI ケーブル', port_count: 2 }),
]
const generic = [summaryOf({ id: 100, kind: 'adapter', maker: '', model: '', name: '変換アダプタ', port_count: 2, mine: false, generic: true })]
const others = [summaryOf({ id: 200, kind: 'device', maker: 'ほか', model: 'H-1', name: 'ハブ', port_count: 5, mine: false })]

const catalogKey = (q: string) => `GET /api/catalog?${catalogSearch({ q, kind: '', page: 1 }).toString()}`
const catalogBody = (definitions: Summary[]) => json({ definitions, page: 1, has_more: false })

type Options = {
  onPick?: (pick: DefinitionPick) => Promise<Outcome>
  busy?: boolean
  cannotPlace?: (d: Summary) => string | null
  onCreate?: (text: string, how: 'ai' | 'self', signal?: AbortSignal) => Promise<void>
  draftAi?: boolean
  handlers?: Parameters<typeof stubApi>[0]
}

function renderBox(o: Options = {}) {
  const calls = stubApi({
    'GET /api/definitions': () => json({ definitions: mine }),
    [catalogKey('')]: () => catalogBody(generic),
    [catalogKey('ハブ')]: () => catalogBody(others),
    ...o.handlers,
  })
  const onPick = vi.fn(o.onPick ?? (() => Promise.resolve<Outcome>({ ok: true })))
  const onCreate = vi.fn(o.onCreate ?? (() => Promise.resolve()))
  const r = renderWithProviders(
    <AddBox onPick={onPick} busy={o.busy ?? false} cannotPlace={o.cannotPlace} onCreate={onCreate} draftAi={o.draftAi ?? false} />,
    { me: signedIn },
  )
  return { ...r, calls, onPick, onCreate }
}

const input = () => screen.getByRole('combobox', { name: '足す' })
const listbox = () => screen.getByRole('listbox')
const group = (name: string) => within(listbox()).getByRole('group', { name })
const option = (name: RegExp) => within(listbox()).getByRole('option', { name })
// draft_ai を付けた /api/me の答え
const withDraftAi = (draftAi: boolean): Me => ({ ...signedIn, user: { public_id: 'user00000001', has_key: false, is_admin: false, draft_ai: draftAi } })
const catalogCalls = (calls: { key: string }[]) => calls.filter((c) => c.key.startsWith('GET /api/catalog'))

afterEach(() => vi.useRealTimers())

describe('AddBox（一覧の上の入力と候補）', () => {
  test('入力に入ると、候補が開く。何も打っていないときは「自分の定義」と「汎用」。行は、種類のアイコン、題名、ポートの数。行の無い群は出さない', async () => {
    const { user } = renderBox()
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    const mineGroup = group('自分の定義')
    const rows = within(mineGroup).getAllByRole('option')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByRole('img', { name: '機器' })).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent('Anker A8381 USB ハブ')
    expect(rows[0]).toHaveTextContent('ポート 4')
    expect(within(rows[1]).getByRole('img', { name: 'ケーブル' })).toBeInTheDocument()
    expect(within(group('汎用')).getByRole('option')).toHaveTextContent('変換アダプタ')
    expect(within(listbox()).queryByRole('group', { name: 'みんなの定義' })).toBeNull()
    // 群の見出し（群の名前は、見出しから）
    expect(within(listbox()).getByText('自分の定義')).toBeInTheDocument()
  })

  test('読み上げ：combobox、aria-controls は listbox、群は group、候補は option。候補の数を、読み上げの領域に出す', async () => {
    const { user } = renderBox()
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    expect(input()).toHaveAttribute('aria-controls', listbox().id)
    expect(input()).toHaveAttribute('aria-autocomplete', 'list')
    expect(input()).not.toHaveAttribute('aria-activedescendant')
    expect(screen.getByRole('status')).toHaveTextContent('候補は 3 件です')
  })

  test('打つと、250 ms 後に 1 回だけ、サーバに尋ねる。「みんなの定義」が出る。自分の定義は、手元の一覧を絞る', async () => {
    const { user, calls } = renderBox()
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    vi.useFakeTimers({ shouldAdvanceTime: false })
    fireEvent.change(input(), { target: { value: 'ハ' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    fireEvent.change(input(), { target: { value: 'ハブ' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(249)
    })
    expect(catalogCalls(calls).map((c) => c.key)).toEqual([catalogKey('')])
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    vi.useRealTimers()
    await within(listbox()).findByRole('group', { name: 'みんなの定義' })
    expect(catalogCalls(calls).map((c) => c.key)).toEqual([catalogKey(''), catalogKey('ハブ')])
    expect(within(group('みんなの定義')).getByRole('option')).toHaveTextContent('ほか H-1 ハブ')
    expect(within(group('自分の定義')).getAllByRole('option')).toHaveLength(1)
  })

  test('先に出した問い合わせの答えが、後から届いても、いまの言葉の候補を上書きしない', async () => {
    // 「ハ」の答えは、releaseOld を呼ぶまで返さない（問い合わせのたびに、新しい応答を作る）
    let releaseOld: () => void = () => {}
    const gate = new Promise<void>((resolve) => (releaseOld = resolve))
    const late = summaryOf({ id: 300, maker: '古い', model: '', name: '答え', mine: false })
    const { user, calls } = renderBox({
      handlers: {
        [catalogKey('ハ')]: () => gate.then(() => catalogBody([late])),
        [catalogKey('ハブ')]: () => catalogBody(others),
      },
    })
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    await user.type(input(), 'ハ')
    // 「ハ」の問い合わせが出たことを確かめる（答えは、まだ返さない）
    await waitFor(() => expect(calls.some((c) => c.key === catalogKey('ハ'))).toBe(true))
    await user.type(input(), 'ブ')
    await within(listbox()).findByRole('option', { name: /ほか H-1 ハブ/ })
    await act(async () => {
      releaseOld()
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(within(listbox()).queryByRole('option', { name: /古い 答え/ })).toBeNull()
    expect(option(/ほか H-1 ハブ/)).toBeInTheDocument()
  })

  test('言葉が多いときは、群に 5 件まで出し、「ほかに ○ 件。言葉を足して、絞ってください」', async () => {
    const many = Array.from({ length: 8 }, (_, i) => summaryOf({ id: 200 + i, maker: 'ほか', model: '', name: `ハブ ${i}`, mine: false }))
    const { user } = renderBox({ handlers: { [catalogKey('ハブ')]: () => catalogBody(many) } })
    await user.click(input())
    await user.type(input(), 'ハブ')
    await within(listbox()).findByRole('group', { name: 'みんなの定義' })
    expect(within(group('みんなの定義')).getAllByRole('option')).toHaveLength(5)
    expect(group('みんなの定義')).toHaveTextContent('ほかに 3 件。言葉を足して、絞ってください')
    // 読み上げにも、ほかにあることを足す（自分の定義 1 件 + みんなの定義 5 件。ほかに 3 件）
    expect(screen.getByRole('status')).toHaveTextContent('候補は 6 件です。ほかに 3 件あります')
  })

  test('自分の定義を選ぶと {definition_id}、汎用・みんなの定義を選ぶと {catalog_definition_id} で、onPick を 1 回呼ぶ', async () => {
    const { user, onPick } = renderBox()
    await user.click(input())
    await user.click(await within(listbox()).findByRole('option', { name: /Anker A8381 USB ハブ/ }))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenLastCalledWith({ definition_id: 1 })
    await user.click(input())
    await user.click(await within(listbox()).findByRole('option', { name: /変換アダプタ/ }))
    expect(onPick).toHaveBeenLastCalledWith({ catalog_definition_id: 100 })
    expect(onPick).toHaveBeenCalledTimes(2)
  })

  test('選んでから終わるまでは、もう 1 度選べない。終わったら、入力を空にし、候補を閉じ、知らせを出す。焦点は入力に残る', async () => {
    let finish: (o: Outcome) => void = () => {}
    const { user, onPick } = renderBox({ onPick: () => new Promise<Outcome>((resolve) => (finish = resolve)) })
    await user.click(input())
    await user.type(input(), 'ハブ')
    const row = await within(listbox()).findByRole('option', { name: /ほか H-1 ハブ/ })
    await user.click(row)
    await user.click(row)
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith({ catalog_definition_id: 200 })
    // 終わるまでは、行を押せない形にする
    for (const o of within(listbox()).getAllByRole('option')) expect(o).toHaveAttribute('aria-disabled', 'true')
    await act(async () => finish({ ok: true }))
    expect(input()).toHaveValue('')
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('status')).toHaveTextContent('ほか H-1 ハブ を足しました')
    // 題名は、向きの違う文字が混ざっても崩れないよう、bdi で包む
    expect(screen.getByRole('status').querySelector('bdi')).toHaveTextContent('ほか H-1 ハブ')
    expect(input()).toHaveFocus()
  })

  test('取り込んで足した後は、自分の定義の一覧と「探す」の覚えを、古い扱いにする', async () => {
    const { user, client, calls } = renderBox()
    await user.click(input())
    await user.click(await within(listbox()).findByRole('option', { name: /変換アダプタ/ }))
    // 開いていた問い合わせは、すぐ取り直す（古い扱いにした印は、取り直すと消える）
    await waitFor(() => expect(calls.filter((c) => c.key === 'GET /api/definitions')).toHaveLength(2))
    await waitFor(() => expect(calls.filter((c) => c.key === catalogKey(''))).toHaveLength(2))
    expect(client.getQueryState(definitionKeys.mine())?.status).toBe('success')
  })

  test('失敗したら、入力を残して、誤りの文を出す', async () => {
    const { user } = renderBox({ onPick: () => Promise.resolve<Outcome>({ ok: false, fields: {}, top: 'この場所の実物は 300 個までです', closed: false }) })
    await user.click(input())
    await user.type(input(), 'ハブ')
    await user.click(await within(listbox()).findByRole('option', { name: /ほか H-1 ハブ/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('この場所の実物は 300 個までです')
    expect(input()).toHaveValue('ハブ')
  })

  test('みんなの定義が、選んだ後に使えなくなっていた（definition_id の欄の 422）ら、候補を取り直して、その旨を出す', async () => {
    const { user, calls } = renderBox({
      onPick: () => Promise.resolve<Outcome>({ ok: false, fields: { definition_id: '自分の定義を選んでください' }, top: null, closed: false }),
    })
    await user.click(input())
    await user.type(input(), 'ハブ')
    await user.click(await within(listbox()).findByRole('option', { name: /ほか H-1 ハブ/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('この定義は、いまは使えません。候補を読み直しました')
    await waitFor(() => expect(calls.filter((c) => c.key === catalogKey('ハブ'))).toHaveLength(2))
  })

  test('ページの側で扱った誤り（closed）では、文を出さず、入力を残す', async () => {
    const { user } = renderBox({ onPick: () => Promise.resolve<Outcome>({ ok: false, fields: {}, top: null, closed: true }) })
    await user.click(input())
    await user.click(await within(listbox()).findByRole('option', { name: /Anker/ }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('キーボード：下で開いて最初の行、上下で移り、端で回る。Enter で選ぶ', async () => {
    const { user, onPick } = renderBox()
    await user.tab()
    expect(input()).toHaveFocus()
    // 焦点が入ると開く。いったん閉じて、下で開き直す
    await within(listbox()).findByRole('group', { name: '汎用' })
    await user.keyboard('{Escape}')
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    const opts = within(listbox()).getAllByRole('option')
    expect(input()).toHaveAttribute('aria-activedescendant', opts[0].id)
    expect(opts[0]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveAttribute('aria-activedescendant', opts[2].id)
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveAttribute('aria-activedescendant', opts[0].id)
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveAttribute('aria-activedescendant', opts[1].id)
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledWith({ definition_id: 2 })
  })

  test('Esc は、候補を閉じるだけ（ほかの Esc の仕組みに渡さない）。Tab で閉じて次へ', async () => {
    const seen: boolean[] = []
    const listen = (e: KeyboardEvent) => {
      if (e.key === 'Escape') seen.push(e.defaultPrevented)
    }
    document.addEventListener('keydown', listen)
    try {
      const { user } = renderWithAfter()
      await user.click(input())
      await within(listbox()).findByRole('group', { name: '汎用' })
      await user.keyboard('{Escape}')
      expect(input()).toHaveAttribute('aria-expanded', 'false')
      expect(seen).toEqual([true])
      expect(input()).toHaveFocus()
      await user.keyboard('{ArrowDown}')
      expect(input()).toHaveAttribute('aria-expanded', 'true')
      await user.tab()
      expect(screen.getByRole('button', { name: '次' })).toHaveFocus()
      expect(input()).toHaveAttribute('aria-expanded', 'false')
    } finally {
      document.removeEventListener('keydown', listen)
    }

    function renderWithAfter() {
      stubApi({ 'GET /api/definitions': () => json({ definitions: mine }), [catalogKey('')]: () => catalogBody(generic) })
      return renderWithProviders(
        <>
          <AddBox onPick={() => Promise.resolve({ ok: true })} busy={false} onCreate={() => Promise.resolve()} draftAi={false} />
          <button type="button">次</button>
        </>,
        { me: signedIn },
      )
    }
  })

  test('変換の途中（isComposing）の Enter では、選ばない', async () => {
    const { user, onPick } = renderBox()
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    await user.keyboard('{ArrowDown}')
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })
    expect(onPick).not.toHaveBeenCalled()
    // Safari の、変換を決める Enter（keyCode 229。isComposing は偽のことがある）
    fireEvent.keyDown(input(), { key: 'Enter', keyCode: 229 })
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  test('置けない定義（cannotPlace）は、行を押せなくして、理由の文を出す', async () => {
    const { user, onPick } = renderBox({ cannotPlace: (d) => (d.kind === 'cable' ? 'ケーブルは、部屋には置けません' : null) })
    await user.click(input())
    const cable = await within(listbox()).findByRole('option', { name: /HDMI ケーブル/ })
    expect(cable).toHaveAttribute('aria-disabled', 'true')
    expect(cable).toHaveTextContent('ケーブルは、部屋には置けません')
    await user.click(cable)
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(onPick).not.toHaveBeenCalled()
  })

  test('ほかの操作を送っている間（busy）は、選べない', async () => {
    const { user, onPick } = renderBox({ busy: true })
    await user.click(input())
    await user.click(await within(listbox()).findByRole('option', { name: /Anker/ }))
    expect(onPick).not.toHaveBeenCalled()
  })

  test('自分の定義の読み込みに失敗しても、汎用は出る', async () => {
    const { user } = renderBox({ handlers: { 'GET /api/definitions': () => failure(500, 'SERVER') } })
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    expect(within(listbox()).queryByRole('group', { name: '自分の定義' })).toBeNull()
    expect(await screen.findByText('候補を読み込めませんでした', { selector: '.add-box-failed' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('候補を読み込めませんでした')
  })

  test('「探す」の問い合わせに失敗したら、「候補を読み込めませんでした」を出す。自分の定義は出したまま', async () => {
    const { user } = renderBox({ handlers: { [catalogKey('')]: () => failure(500, 'SERVER') } })
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '自分の定義' })
    expect(await screen.findByText('候補を読み込めませんでした', { selector: '.add-box-failed' })).toBeVisible()
    expect(within(listbox()).queryByRole('group', { name: '汎用' })).toBeNull()
  })

  test('候補の、行でない所（群の見出し、「ほかに」の文）を押しても、焦点は入力に残り、候補は開いたまま', async () => {
    const many = Array.from({ length: 8 }, (_, i) => summaryOf({ id: 200 + i, maker: 'ほか', model: '', name: `ハブ ${i}`, mine: false }))
    const { user } = renderBox({ handlers: { [catalogKey('ハブ')]: () => catalogBody(many) } })
    await user.click(input())
    await user.type(input(), 'ハブ')
    await within(listbox()).findByRole('group', { name: 'みんなの定義' })
    await user.click(within(listbox()).getByText('みんなの定義'))
    expect(input()).toHaveFocus()
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    await user.click(within(listbox()).getByText(/ほかに 3 件/))
    expect(input()).toHaveFocus()
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    // 候補の入れ物は、Tab で止まらない
    expect(listbox()).toHaveAttribute('tabindex', '-1')
  })

  test('何も打っていない → 打つ → 消す：空に戻したら、待たずに、自分の定義の全部と汎用に戻り、「みんなの定義」は残らない', async () => {
    const { user } = renderBox()
    await user.click(input())
    await within(listbox()).findByRole('group', { name: '汎用' })
    await user.type(input(), 'ハブ')
    await within(listbox()).findByRole('group', { name: 'みんなの定義' })
    fireEvent.change(input(), { target: { value: '' } })
    // 待たずに（find を使わずに）確かめる
    expect(within(listbox()).queryByRole('group', { name: 'みんなの定義' })).toBeNull()
    expect(within(group('自分の定義')).getAllByRole('option')).toHaveLength(2)
    expect(within(group('汎用')).getByRole('option')).toHaveTextContent('変換アダプタ')
  })

  test('onPick が例外を投げても、誤りの文を出し、もう一度選べる', async () => {
    let first = true
    const { user, onPick } = renderBox({
      onPick: () => {
        if (first) {
          first = false
          return Promise.reject(new Error('落ちた'))
        }
        return Promise.resolve<Outcome>({ ok: true })
      },
    })
    await user.click(input())
    await user.click(await within(listbox()).findByRole('option', { name: /Anker/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('エラーが起きました')
    await user.click(within(listbox()).getByRole('option', { name: /Anker/ }))
    expect(onPick).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('status')).toHaveTextContent('を足しました')
  })

  describe('「作る」の行（候補に無いものを、その場で作る）', () => {
    const aiRow = (q: string) => `『${q}』の定義を、Claude に作ってもらう`
    const selfRow = (q: string) => `『${q}』の定義を、自分で作る`

    test('言葉を打っているとき、候補の最後に 2 つの行（Claude、自分で）。何も打っていないときは出ない', async () => {
      const { user } = renderBox({ draftAi: true })
      await user.click(input())
      await within(listbox()).findByRole('group', { name: '汎用' })
      expect(within(listbox()).queryByRole('option', { name: /の定義を、/ })).toBeNull()
      await user.type(input(), 'ハブ')
      await within(listbox()).findByRole('group', { name: 'みんなの定義' })
      const opts = within(listbox()).getAllByRole('option')
      expect(opts.at(-2)).toHaveAccessibleName(aiRow('ハブ'))
      expect(opts.at(-1)).toHaveAccessibleName(selfRow('ハブ'))
      // 候補の数には、作るの行を数えない
      expect(screen.getByRole('status')).toHaveTextContent('候補は 2 件です')
    })

    test('候補が 0 件でも、作るの行で開く。draft_ai が偽なら「自分で作る」だけ', async () => {
      const { user } = renderBox({ handlers: { [catalogKey('ZZZ')]: () => catalogBody([]) } })
      await user.click(input())
      await user.type(input(), 'ZZZ')
      expect(input()).toHaveAttribute('aria-expanded', 'true')
      const opts = within(listbox()).getAllByRole('option')
      expect(opts).toHaveLength(1)
      expect(opts[0]).toHaveAccessibleName(selfRow('ZZZ'))
    })

    test('「自分で作る」を押すと、onCreate(前後の空白を除いた文, self)。キーボード（上で最後の行、Enter）でも', async () => {
      const { user, onCreate } = renderBox({ handlers: { [catalogKey('ZZZ')]: () => catalogBody([]) } })
      await user.click(input())
      await user.type(input(), '  ZZZ ')
      await user.click(within(listbox()).getByRole('option', { name: selfRow('ZZZ') }))
      expect(onCreate).toHaveBeenCalledWith('ZZZ', 'self')
      await user.click(input())
      await user.keyboard('{ArrowUp}')
      expect(input()).toHaveAttribute('aria-activedescendant', within(listbox()).getByRole('option', { name: selfRow('ZZZ') }).id)
      await user.keyboard('{Enter}')
      expect(onCreate).toHaveBeenCalledTimes(2)
    })

    test('「Claude に作ってもらう」：待つ間、入力の下に「Claude に尋ねています…」（読み上げにも）。もう 1 度は押せない。ほかの行は選べる', async () => {
      let finish: () => void = () => {}
      const { user, onCreate, onPick } = renderBox({
        draftAi: true,
        onCreate: (_, how) => (how === 'ai' ? new Promise<void>((resolve) => (finish = resolve)) : Promise.resolve()),
      })
      await user.click(input())
      await user.type(input(), 'ハブ')
      await within(listbox()).findByRole('group', { name: 'みんなの定義' })
      await user.click(within(listbox()).getByRole('option', { name: aiRow('ハブ') }))
      expect(onCreate).toHaveBeenCalledWith('ハブ', 'ai', expect.any(AbortSignal))
      expect(screen.getByText(ASKING_TEXT, { selector: '.add-box-asking' })).toBeVisible()
      expect(screen.getByRole('status')).toHaveTextContent(ASKING_TEXT)
      // 言葉は残す
      expect(input()).toHaveValue('ハブ')
      await user.click(input())
      const ai = within(listbox()).getByRole('option', { name: aiRow('ハブ') })
      expect(ai).toHaveAttribute('aria-disabled', 'true')
      await user.click(ai)
      expect(onCreate).toHaveBeenCalledTimes(1)
      // ほかの操作は止めない（自分の定義を選べる）
      expect(within(listbox()).getByRole('option', { name: /ほか H-1 ハブ/ })).not.toHaveAttribute('aria-disabled')
      await user.click(within(listbox()).getByRole('option', { name: /ほか H-1 ハブ/ }))
      expect(onPick).toHaveBeenCalledTimes(1)
      await act(async () => finish())
      expect(screen.queryByText(ASKING_TEXT, { selector: '.add-box-asking' })).toBeNull()
    })

    test('待つ間に入力を打ち直したら、前の答えを捨てる（signal を止める）。前の答えが来た後は、新しい言葉で、また押せる', async () => {
      const finishers: (() => void)[] = []
      const signals: (AbortSignal | undefined)[] = []
      const { user, onCreate } = renderBox({
        draftAi: true,
        handlers: { [catalogKey('ZZZ')]: () => catalogBody([]), [catalogKey('ZZZY')]: () => catalogBody([]) },
        onCreate: (_, how, signal) => {
          signals.push(signal)
          return how === 'ai' ? new Promise<void>((resolve) => finishers.push(resolve)) : Promise.resolve()
        },
      })
      await user.click(input())
      await user.type(input(), 'ZZZ')
      await user.click(within(listbox()).getByRole('option', { name: aiRow('ZZZ') }))
      expect(signals[0]?.aborted).toBe(false)
      await user.click(input())
      await user.type(input(), 'Y')
      expect(signals[0]?.aborted).toBe(true)
      // 前の答えを待っている間は、押せないまま（「Claude に尋ねています…」のまま）
      expect(within(listbox()).getByRole('option', { name: aiRow('ZZZY') })).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByText(ASKING_TEXT, { selector: '.add-box-asking' })).toBeVisible()
      await act(async () => finishers[0]())
      const again = within(listbox()).getByRole('option', { name: aiRow('ZZZY') })
      expect(again).not.toHaveAttribute('aria-disabled')
      await user.click(again)
      expect(onCreate).toHaveBeenCalledTimes(2)
      expect(onCreate).toHaveBeenLastCalledWith('ZZZY', 'ai', expect.any(AbortSignal))
      expect(signals[1]?.aborted).toBe(false)
    })

    test('onCreate が例外を投げても、待つのをやめる', async () => {
      const { user } = renderBox({ draftAi: true, onCreate: () => Promise.reject(new Error('x')) })
      await user.click(input())
      await user.type(input(), 'ハブ')
      await user.click(await within(listbox()).findByRole('option', { name: aiRow('ハブ') }))
      await waitFor(() => expect(screen.queryByText(ASKING_TEXT, { selector: '.add-box-asking' })).toBeNull())
    })

    test('選んで足している間（locked）は、作るの行も押せない', async () => {
      const { user, onCreate } = renderBox({ busy: true })
      await user.click(input())
      await user.type(input(), 'ハブ')
      const row = await within(listbox()).findByRole('option', { name: selfRow('ハブ') })
      expect(row).toHaveAttribute('aria-disabled', 'true')
      await user.click(row)
      expect(onCreate).not.toHaveBeenCalled()
    })

    test('上限に達した（429 DRAFT_LIMIT）後、取り直した me が draft_ai: false なら、Claude の行と、送ることの文が消える', async () => {
      stubApi({
        'GET /api/definitions': () => json({ definitions: mine }),
        [catalogKey('')]: () => catalogBody(generic),
        [catalogKey('ハブ')]: () => catalogBody(others),
        'POST /api/definitions/draft': () => failure(429, 'DRAFT_LIMIT'),
        'GET /api/me': () => json(withDraftAi(false)),
      })
      // 図の一覧の側と同じつなぎ方（draft_ai は useMe から、作る道は useCreateDefinition）
      function Live() {
        const draftAi = useMe().data?.user?.draft_ai === true
        const create = useCreateDefinition()
        return <AddBox onPick={() => Promise.resolve<Outcome>({ ok: true })} busy={false} onCreate={create} draftAi={draftAi} />
      }
      const { user } = renderWithProviders(<Live />, { route: '/places/1/diagrams/1', me: withDraftAi(true) })
      expect(screen.getByText(PRIVACY_TEXT)).toBeInTheDocument()
      await user.type(input(), 'ハブ')
      await user.click(await within(listbox()).findByRole('option', { name: /Claude に作ってもらう/ }))
      await waitFor(() => expect(screen.queryByText(PRIVACY_TEXT)).toBeNull())
      await user.click(input())
      await within(listbox()).findByRole('option', { name: /自分で作る/ })
      expect(within(listbox()).queryByRole('option', { name: /Claude に作ってもらう/ })).toBeNull()
    })

    test('入力のそばに、Claude に送ることを書く（draft_ai のときだけ）。入力の説明にもつなぐ', async () => {
      const first = renderBox({ draftAi: true })
      expect(screen.getByText(PRIVACY_TEXT)).toBeVisible()
      expect(PRIVACY_TEXT).toBe('Claude に作ってもらうときは、入力した文を、Anthropic の Claude に送ります')
      expect(input()).toHaveAccessibleDescription(PRIVACY_TEXT)
      first.unmount()
      renderBox({ draftAi: false })
      expect(screen.queryByText(PRIVACY_TEXT)).toBeNull()
    })

    test('登録のモーダルで「保存して置く」と、置いた知らせ（announcePlaced）を受けて、入力を空にし、「○○ を足しました」', async () => {
      const { user } = renderBox()
      await user.click(input())
      await user.type(input(), 'ZZZ')
      act(() => announcePlaced('新しい ハブ'))
      expect(input()).toHaveValue('')
      expect(screen.getByRole('status')).toHaveTextContent('新しい ハブ を足しました')
      expect(screen.getByText('を足しました', { exact: false, selector: '.add-box-notice' })).toBeVisible()
    })
  })
})
