import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { messageFor } from '../../api/session'
import { onPlaced } from '../../app/placeTarget'
import { codeOf } from '../../app/queryClient'
import { definitionKeys, listMine, searchCatalog } from '../../definitions/api'
import { titleOf } from '../../definitions/format'
import KindIcon from '../../definitions/KindIcon'
import type { Summary } from '../../definitions/types'
import { IconAdd } from '../../ui/icons'
import { unplacedText, type Outcome } from '../outcome'
import type { DefinitionPick } from '../types'
import { addCandidates, matchesWords, type Group } from './addCandidates'

type Props = {
  // 候補を選んだ（自分の定義は definition_id、汎用・みんなの定義は catalog_definition_id）。実物を作って、図に載せる・部屋に置く
  onPick: (pick: DefinitionPick) => Promise<Outcome>
  // ほかの操作を送っている最中（選べない）
  busy: boolean
  // 置けない定義の理由（配置図のケーブル）。null なら置ける。理由のある行は、押せなくして、その文を出す
  cannotPlace?: (d: Summary) => string | null
  // 「作る」の行を選んだ（text は、前後の空白を除いた入力の文）。Claude に作ってもらう（ai）は、答えを待つ間、終わらない。
  // signal は、待つ間に入力を打ち直したら止める（止められた答えは、捨てる）
  onCreate: (text: string, how: 'ai' | 'self', signal?: AbortSignal) => Promise<void>
  // Claude に作ってもらえるか（/api/me の draft_ai）。偽なら「自分で作る」の行だけ
  draftAi: boolean
  // 入力の欄（一覧が空のときの「実物を足す」から、焦点を移す）
  inputRef?: Ref<HTMLInputElement>
}

// 打つのが止まってから、サーバに尋ねるまでの時間
export const SEARCH_DELAY_MS = 250
// サーバの上限（DefinitionController::MAX_QUERY_LENGTH）
const MAX_QUERY_LENGTH = 100
// 選んだみんなの定義が、選ぶまでの間に使えなくなっていた（公開をやめた・隠された・消された。サーバは definition_id の欄の 422）
export const GONE_TEXT = 'この定義は、いまは使えません。候補を読み直しました'
// 自分の定義か「探す」の問い合わせに失敗した（読めた群は、出したまま）
export const LOAD_FAILED_TEXT = '候補を読み込めませんでした'
// Claude の答えを待っている間
export const ASKING_TEXT = 'Claude に尋ねています…'
// 入力のそばに書く（draft_ai のときだけ。設計書 5.17）
export const PRIVACY_TEXT = 'Claude に作ってもらうときは、入力した文を、Anthropic の Claude に送ります'

type GroupKey = 'mine' | 'generic' | 'others'
const GROUPS: { key: GroupKey; label: string }[] = [
  { key: 'mine', label: '自分の定義' },
  { key: 'generic', label: '汎用' },
  { key: 'others', label: 'みんなの定義' },
]

type DefRow = { key: string; d: Summary; pick: DefinitionPick; reason: string | null }
// 「作る」の行（言葉を打っているとき、候補の最後に）
type CreateRow = { key: string; how: 'ai' | 'self' }
type Row = DefRow | CreateRow

// 一覧の上の入力（設計書 5.17「入力と候補」）。ラベルは「足す」。欄に入ると、下に候補が開く（コンボボックス）。
// 候補は「自分の定義」「汎用」「みんなの定義」の 3 つの群。何も打っていないときは、自分の定義の全部と、汎用。
// 打つと、自分の定義は手元の一覧を絞り、汎用とみんなの定義は、打つのが止まってから（250 ms）サーバに尋ねる（/api/catalog）。
// 問い合わせは言葉ごとの覚え（TanStack Query のキー）に入るので、先に出した問い合わせの答えが後から届いても、いまの言葉の候補を
// 上書きしない。答えを待つ間は、前の答えを、いまの言葉で絞って出す。
// 選ぶと onPick（1 回だけ。終わるまで、もう 1 度選べない）。うまくいったら、入力を空にして閉じ、知らせを読み上げの領域に出す
// （焦点は入力に残る。候補の行は焦点を取らない）。失敗したら、入力を残して、誤りの文を出す。
// 操作：下で開いて最初の行、上下で移る（端で回る）、Enter で選ぶ（変換の途中は選ばない）、Esc で閉じる（図の選択はやめない）、Tab で閉じて次へ。
// 言葉を打っているときは、候補の最後に「作る」の行（Claude に作ってもらう・自分で作る）を、同じ listbox の option として出す（候補が 0 件でも）。
// Claude の答えを待つ間は、入力の下に「Claude に尋ねています…」。その行は、もう 1 度は押せない（ほかの操作は止めない）
export default function AddBox({ onPick, busy, cannotPlace, onCreate, draftAi, inputRef }: Props) {
  const id = useId()
  const client = useQueryClient()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  // いま選びかけている行（キー）。null なら無し
  const [activeKey, setActiveKey] = useState<string | null>(null)
  // 足した定義の題名（「○○ を足しました」）
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 選んで、終わるのを待っている（busy が届く前に重ねて選ばないよう、ref でも持つ）
  const [picking, setPicking] = useState(false)
  const pickingRef = useRef(false)
  // Claude の答えを待っている（ref は、描き直しの前の 2 回目を止める）
  const [asking, setAsking] = useState(false)
  const askingRef = useRef(false)
  // 待っている問い合わせ。入力を打ち直したら止める（答えを捨てる。前の答えが来るまでは、Claude の行は押せないまま）
  const askRef = useRef<AbortController | null>(null)

  // 登録のモーダルの「保存して置く」で置けた：入力を空にし、知らせを出す（候補から選んで足したときと同じ）
  useEffect(
    () =>
      onPlaced((title) => {
        setText('')
        setOpen(false)
        setActiveKey(null)
        setError(null)
        setNotice(title)
      }),
    [],
  )

  const q = text.trim().slice(0, MAX_QUERY_LENGTH)
  // サーバに尋ねる言葉（打つのが止まってから。空に戻したときは、すぐ）
  const [delayed, setDelayed] = useState('')
  useEffect(() => {
    if (q === '') return
    const timer = setTimeout(() => setDelayed(q), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [q])
  const searched = q === '' ? '' : delayed

  // 欄に入るまでは、尋ねない
  const mine = useQuery({ queryKey: definitionKeys.mine(), queryFn: listMine, enabled: open })
  const params = { q: searched, kind: '' as const, page: 1 }
  const catalog = useQuery({
    queryKey: definitionKeys.catalog(params),
    queryFn: () => searchCatalog(params),
    enabled: open,
    placeholderData: (previous) => previous,
  })
  // サーバの答えが、いまの言葉のものでない（打つのが止まるのを待っている、答えを待っている）ときは、いまの言葉で絞って出す
  const fresh = !catalog.isPlaceholderData && searched === q
  const catalogRows = catalog.data?.definitions ?? []
  const shownCatalog = fresh ? catalogRows : q === '' ? [] : catalogRows.filter((d) => matchesWords(d, q))
  const candidates = addCandidates(mine.data ?? [], shownCatalog, q)

  const rowsOf = (key: GroupKey, group: Group): DefRow[] =>
    group.rows.map((d) => ({
      key: `${key}-${d.id}`,
      d,
      pick: key === 'mine' ? { definition_id: d.id } : { catalog_definition_id: d.id },
      reason: cannotPlace?.(d) ?? null,
    }))
  const groups = GROUPS.map((g) => ({ ...g, group: candidates[g.key], rows: rowsOf(g.key, candidates[g.key]) })).filter((g) => g.rows.length > 0)
  const defRows = groups.flatMap((g) => g.rows)
  const createRows: CreateRow[] = q === '' ? [] : [...(draftAi ? [{ key: 'create-ai', how: 'ai' as const }] : []), { key: 'create-self', how: 'self' }]
  const rows: Row[] = [...defRows, ...createRows]
  const shown = open && rows.length > 0
  const more = groups.reduce((n, g) => n + g.group.more, 0)
  // 読み込みの失敗（ログインの切れは、ページの側で扱う）
  const failedQuery = (e: unknown) => e !== null && codeOf(e) !== 'UNAUTHENTICATED'
  const loadFailed = open && (failedQuery(mine.error) || failedQuery(catalog.error))
  const locked = picking || busy
  const active = shown ? (rows.find((r) => r.key === activeKey) ?? null) : null
  const optionId = (key: string) => `${id}-option-${key}`
  const listId = `${id}-list`

  // 選んでいる行を、候補の中の見える所へ
  const activeId = active ? optionId(active.key) : undefined
  useEffect(() => {
    if (activeId === undefined) return
    document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeId])

  const create = async (row: CreateRow) => {
    if (locked || (row.how === 'ai' && askingRef.current)) return
    setError(null)
    setNotice(null)
    setOpen(false)
    setActiveKey(null)
    if (row.how === 'self') return onCreate(q, 'self')
    askingRef.current = true
    setAsking(true)
    const controller = new AbortController()
    askRef.current = controller
    try {
      await onCreate(q, 'ai', controller.signal)
    } catch {
      // 失敗の扱いは onCreate の側（ここでは、待つのをやめるだけ）
    } finally {
      askRef.current = null
      askingRef.current = false
      setAsking(false)
    }
  }

  const choose = (row: Row) => void ('how' in row ? create(row) : pick(row))

  const pick = async (row: DefRow) => {
    if (row.reason !== null || busy || pickingRef.current) return
    pickingRef.current = true
    setPicking(true)
    setError(null)
    setNotice(null)
    let outcome: Outcome
    try {
      outcome = await onPick(row.pick)
    } catch (e) {
      // 投げられた誤りも、文にして出す（処理されない reject を漏らさない）
      outcome = { ok: false, fields: {}, top: messageFor(codeOf(e)), closed: false }
    } finally {
      pickingRef.current = false
      setPicking(false)
    }
    const fromCatalog = row.pick.catalog_definition_id !== undefined
    // 取り込むと、自分の写しが増え、探すの答えの my_copy_ids が変わる。使えなくなっていたときも、候補を取り直す
    if (fromCatalog && (outcome.ok || !outcome.closed)) {
      void client.invalidateQueries({ queryKey: definitionKeys.mine() })
      void client.invalidateQueries({ queryKey: [...definitionKeys.all, 'catalog'] })
    }
    if (outcome.ok) {
      setText('')
      setOpen(false)
      setActiveKey(null)
      setNotice(titleOf(row.d))
      return
    }
    if (outcome.closed) return
    setError(fromCatalog && 'definition_id' in outcome.fields ? GONE_TEXT : unplacedText(outcome))
  }

  const move = (step: 1 | -1) => {
    if (rows.length === 0) return
    const index = active === null ? -1 : rows.indexOf(active)
    const next = index === -1 ? (step === 1 ? 0 : rows.length - 1) : (index + step + rows.length) % rows.length
    setActiveKey(rows[next].key)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 変換の途中のキー（Safari の、変換を決める Enter は、isComposing が偽で keyCode 229）
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      if (!open) {
        setOpen(true)
        setActiveKey(rows.length === 0 ? null : (step === 1 ? rows[0] : rows[rows.length - 1]).key)
        return
      }
      move(step)
    } else if (e.key === 'Enter') {
      if (active === null) return
      e.preventDefault()
      choose(active)
    } else if (e.key === 'Escape') {
      if (!shown) return
      // 候補を閉じるだけ（図の画面の、選ぶのをやめる Esc は、preventDefault された Esc を見ない）
      e.preventDefault()
      setOpen(false)
      setActiveKey(null)
    } else if (e.key === 'Tab') {
      setOpen(false)
      setActiveKey(null)
    }
  }

  // 候補の数には、作るの行を数えない
  const count = shown ? `候補は ${defRows.length} 件です${more > 0 ? `。ほかに ${more} 件あります` : ''}` : ''
  const status = [asking ? ASKING_TEXT : '', loadFailed ? LOAD_FAILED_TEXT : '', count].filter((t) => t !== '').join('。')
  const describedBy = [error ? `${id}-error` : '', draftAi ? `${id}-privacy` : ''].filter((t) => t !== '').join(' ') || undefined

  return (
    <div className="add-box">
      <label htmlFor={`${id}-input`} className="field-label">
        足す
      </label>
      <input
        ref={inputRef}
        id={`${id}-input`}
        type="text"
        role="combobox"
        autoComplete="off"
        enterKeyHint="go"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-describedby={describedBy}
        maxLength={MAX_QUERY_LENGTH}
        placeholder="名前や型番"
        value={text}
        onChange={(e) => {
          askRef.current?.abort()
          setText(e.target.value)
          setOpen(true)
          setActiveKey(null)
          setNotice(null)
          setError(null)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false)
          setActiveKey(null)
        }}
        onKeyDown={onKeyDown}
      />
      <div
        id={listId}
        role="listbox"
        aria-label="候補"
        aria-busy={locked}
        className="add-box-list"
        hidden={!shown}
        // Tab では止まらない（スクロールの入れ物が焦点を取らないように）
        tabIndex={-1}
        // 候補のどこを押しても（行、見出し、「ほかに」の文、スクロールバー）、焦点は入力に残す（候補が閉じないように）
        onMouseDown={(e) => e.preventDefault()}
      >
        {groups.map((g) => (
          <div key={g.key} role="group" aria-labelledby={`${id}-head-${g.key}`} className="add-box-group">
            <div role="presentation" id={`${id}-head-${g.key}`} className="add-box-head">
              {g.label}
            </div>
            {g.rows.map((row) => {
              const title = titleOf(row.d)
              return (
                <div
                  key={row.key}
                  id={optionId(row.key)}
                  role="option"
                  aria-selected={active?.key === row.key}
                  aria-disabled={row.reason !== null || locked || undefined}
                  className="add-box-option"
                  onClick={() => choose(row)}
                >
                  <KindIcon kind={row.d.kind} />
                  <span className="add-box-text">
                    <span className="add-box-title" title={title}>
                      {title}
                    </span>
                    <span className="small">
                      ポート {row.d.port_count}
                      {row.reason && `・${row.reason}`}
                    </span>
                  </span>
                </div>
              )
            })}
            {g.group.more > 0 && (
              <div role="presentation" className="small add-box-more">
                {`ほかに ${g.group.more} 件。言葉を足して、絞ってください`}
              </div>
            )}
          </div>
        ))}
        {createRows.map((row) => (
          <div
            key={row.key}
            id={optionId(row.key)}
            role="option"
            aria-selected={active?.key === row.key}
            aria-disabled={locked || (row.how === 'ai' && asking) || undefined}
            className="add-box-option add-box-create"
            onClick={() => choose(row)}
          >
            <span className="kind-icon" aria-hidden="true">
              <IconAdd focusable="false" />
            </span>
            <span className="add-box-text">
              <span className="add-box-title">
                『<bdi>{q}</bdi>』の定義を、{row.how === 'ai' ? 'Claude に作ってもらう' : '自分で作る'}
              </span>
            </span>
          </div>
        ))}
      </div>
      {draftAi && (
        <p id={`${id}-privacy`} className="small add-box-privacy">
          {PRIVACY_TEXT}
        </p>
      )}
      {asking && (
        <p className="small add-box-asking" aria-hidden="true">
          {ASKING_TEXT}
        </p>
      )}
      {loadFailed && (
        <p className="small add-box-failed" aria-hidden="true">
          {LOAD_FAILED_TEXT}
        </p>
      )}
      <p role="status" className="visually-hidden">
        {notice !== null ? (
          <>
            <bdi>{notice}</bdi> を足しました
          </>
        ) : (
          status
        )}
      </p>
      {notice !== null && (
        <p className="small add-box-notice" aria-hidden="true">
          <bdi>{notice}</bdi> を足しました
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  )
}
