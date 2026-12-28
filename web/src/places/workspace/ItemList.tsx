import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import KindIcon from '../../definitions/KindIcon'
import IconButton from '../../ui/IconButton'
import { IconAdd } from '../../ui/icons'
import type { ListRow, ListSort } from '../listRows'
import { useReadOnly } from '../readOnly'

type Props = {
  // 並べ替えた後の行（listRows の sortRows）
  rows: ListRow[]
  sort: ListSort
  onSort: (sort: ListSort) => void
  // 選んでいる実物（その行に印）。無ければ null
  selectedId: number | null
  // 行の名前を押した
  onSelect: (row: ListRow) => void
  // 行の右のボタンを押した（action のある行だけ）。Promise を返すときは、送り終えたら、うまくいったか（真偽）
  onAction: (row: ListRow) => void | Promise<boolean>
  // 右のボタンの名前（実物の名前を入れる。同じ一覧に、同じ名前のボタンを並べない）
  actionLabel: (row: ListRow) => string
  // 送っている最中（右のボタンを押せない）
  busy: boolean
  // 実物が 1 つも無いときに出す、一覧の上の入力（足す）へ焦点を移すボタン
  emptyAction?: ReactNode
}

const SORTS: { value: ListSort; label: string }[] = [
  { value: 'name', label: '名前' },
  { value: 'kind', label: '種類' },
]

// 左のパネルの「一覧」（結線図と配置図で共通。設計書 5.15）。この場所の実物の全部を、1 つの並びで出す。
// 行は、種類の印、名前（押すと選ぶ）、⚠、右のボタン（図に載せる・部屋に置く）。行の文（note）は、見える所には出さない（詳細に出す。設計書 5.18）。
// いまの図に出ていない行は薄く（is-off）し、理由の文は、読み上げだけに残す（色だけで伝えない）。
// 上に、並べ替え（名前｜種類）の切り替え。選んでいる行が変わったら、その行を見える所へ寄せる。
// 読み取り専用（readOnly.ts）のときは、右のボタンと、空のときの「足す」へのボタンを描かない（並べ替えと、行を選ぶは、できる）
export default function ItemList({ rows, sort, onSort, selectedId, onSelect, onAction, actionLabel, busy, emptyAction }: Props) {
  const id = useId()
  const readOnly = useReadOnly()
  const listRef = useRef<HTMLUListElement>(null)
  const radios = useRef<(HTMLButtonElement | null)[]>([])

  // 選んでいる行を、見える所へ（見えていれば動かさない）。図の上で選んだときに、一覧の中で迷わないように
  useEffect(() => {
    if (selectedId === null) return
    listRef.current?.querySelector<HTMLElement>(`li[data-item-id="${selectedId}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId])

  // 右のボタンで載せた・置いた行は、ボタンが消える（取り直しは、送り終えた後に届く）。焦点が行き場を失ったら、その行の名前のボタンへ。
  // 失敗したら、覚えた行を消す（失敗の後に、別の道でボタンが消えても、焦点を動かさない）。行が無くなっても消す
  const refocus = useRef<number | null>(null)
  useEffect(() => {
    const itemId = refocus.current
    if (itemId === null) return
    const row = rows.find((r) => r.itemId === itemId)
    if (row && row.action !== null) return
    refocus.current = null
    const lost = document.activeElement === null || document.activeElement === document.body
    if (row && lost) listRef.current?.querySelector<HTMLElement>(`li[data-item-id="${itemId}"] .list-select`)?.focus()
  }, [rows])
  const act = (row: ListRow) => {
    refocus.current = row.itemId
    const done = onAction(row)
    if (done)
      void done.then((ok) => {
        if (!ok && refocus.current === row.itemId) refocus.current = null
      })
  }

  // 並べ替えの切り替えは、ラジオボタンの組（選んでいるものだけが Tab で入り、矢印で替わる。端で回る）
  const onSortKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    e.preventDefault()
    const next = (index + step + SORTS.length) % SORTS.length
    onSort(SORTS[next].value)
    radios.current[next]?.focus()
  }

  return (
    <section className="item-list" aria-labelledby={`${id}-title`}>
      <div className="item-list-head">
        <h2 id={`${id}-title`}>実物</h2>
        {rows.length > 0 && (
          <div className="list-sort">
            <span id={`${id}-sort`} className="small">
              並べ替え
            </span>
            <div role="radiogroup" aria-labelledby={`${id}-sort`} className="segmented">
              {SORTS.map((s, i) => (
                <button
                  key={s.value}
                  ref={(el) => {
                    radios.current[i] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={sort === s.value}
                  tabIndex={sort === s.value ? 0 : -1}
                  onClick={() => onSort(s.value)}
                  onKeyDown={(e) => onSortKey(e, i)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="item-list-empty">
          <p className="small">実物は、まだありません</p>
          {!readOnly && emptyAction}
        </div>
      ) : (
        <ul className="list-rows" ref={listRef}>
          {rows.map((row) => {
            const current = row.itemId === selectedId
            const className = [!row.shown && 'is-off', current && 'is-current'].filter(Boolean).join(' ') || undefined
            return (
              <li key={row.itemId} className={className} data-item-id={row.itemId}>
                {/* 読み上げの名前は、種類の印、名前、（薄い行は）理由の文、警告の順。文は詳細に出すので、見える所には出さない */}
                <button type="button" className="list-select" title={row.title} aria-current={current ? 'true' : undefined} onClick={() => onSelect(row)}>
                  <KindIcon kind={row.kind} />{' '}
                  <span className="list-text">
                    <span className="list-name">{row.title}</span>
                    {/* 薄い行の理由は、読み上げだけに残す（色だけで伝えない）。空白は、読み上げの名前の区切り */}
                    {!row.shown && row.note !== null && (
                      <>
                        {' '}
                        <span className="visually-hidden">{row.note}</span>
                      </>
                    )}
                  </span>
                  {row.warning !== null && ' '}
                  {row.warning !== null && (
                    <span className="list-warning" role="img" aria-label={row.warning} title={row.warning}>
                      ⚠
                    </span>
                  )}
                </button>
                {row.action !== null && !readOnly && (
                  <span className="list-actions">
                    <IconButton
                      icon={IconAdd}
                      label={actionLabel(row)}
                      title={row.action === 'put' ? 'この図に載せる' : 'この部屋に置く'}
                      busy={busy}
                      onClick={() => act(row)}
                    />
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
