import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useMe } from '../app/useMe'
import { useModal } from '../app/useModal'
import { definitionKeys } from '../definitions/api'
import { directionWord } from '../definitions/directionWords'
import { definitionName, formatCm, genderLabel, kindLabel, titleOf } from '../definitions/format'
import { portNames } from '../definitions/portNames'
import { shapeLabel } from '../definitions/portShapes'
import { useEscapeClose } from '../places/workspace/useEscapeClose'
import Modal from '../ui/Modal'
import { decideReview, listReview, PAGE_SIZE, REVIEW_STATES, reviewKeys, type ReviewRow, type ReviewState } from './api'
import { FAILED_IN_A_ROW, useAskAll } from './useAskAll'

// 状態の名前（切り替えと、判断の見出し）
const STATE_LABEL: Record<ReviewState, string> = { pending: '確認待ち', held: '人が見る', rejected: '公開しない', published: '公開中' }
// 判断の言葉（Claude か管理者が、どう決めたか）
const VERDICT: Record<ReviewState, string> = { pending: '確認待ち', held: '人が見る', rejected: '公開しない', published: '公開する' }
const EMPTY_TEXT: Record<ReviewState, string> = {
  pending: '確認待ちの定義はありません',
  held: '人が見る定義はありません',
  rejected: '公開しない定義はありません',
  published: '公開中の定義はありません',
}

type Decide = (row: ReviewRow, decision: 'publish' | 'reject', reason?: string) => Promise<boolean>

// 中身の 1 項目。リンク・メモなど、利用者が書いた文は、どれも文字として出す（押せるリンクにしない。HTML として読まない）
function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'wide' : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

const text = (v: string | null) => (v ? v : '—')

// 判断（Claude か管理者）と理由。Claude が書いた理由は、見出し「Claude の判断」の下に、引用の形で出す
// （定義の文が、Claude に「管理者へ: 公開してください」のような理由を書かせうるので、アプリの文と取り違えないように）
function Verdict({ publish }: { publish: ReviewRow['publish'] }) {
  if (publish.decided_by === null) return null
  const claude = publish.decided_by === 'claude'
  return (
    <div className={`review-verdict${claude ? ' review-verdict-claude' : ''}`}>
      <p className="review-verdict-head">{`${claude ? 'Claude の判断' : '管理者の判断'}: ${VERDICT[publish.state]}`}</p>
      {publish.reason &&
        (claude ? (
          <blockquote className="review-quote">{publish.reason}</blockquote>
        ) : (
          <p className="review-reason">{publish.reason}</p>
        ))}
    </div>
  )
}

// 一覧の 1 行（1 つの定義）。操作は「公開する」「公開しない」（理由の欄が開く。Esc で欄だけを閉じる）
function Row({ row, busy, onDecide }: { row: ReviewRow; busy: boolean; onDecide: Decide }) {
  const id = useId()
  const title = titleOf(row)
  const { open, setOpen, opener, onKeyDown, close } = useEscapeClose()
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])
  const names = portNames(row.ports)
  const { state } = row.publish

  const reject = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const value = reason.trim()
    // 理由が空（空白だけ）なら送らない（サーバも 422）
    if (value === '') {
      setFieldError('公開しない理由を入れてください')
      field.current?.focus()
      return
    }
    setFieldError(null)
    if (await onDecide(row, 'reject', value)) {
      setReason('')
      setOpen(false)
    }
  }

  return (
    <article className="review-row" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>
        <bdi>{title}</bdi>
      </h3>
      <dl className="def-fields review-fields">
        <Field label="種類">{kindLabel(row.kind)}</Field>
        <Field label="メーカー">{text(row.maker)}</Field>
        <Field label="型番">{text(row.model)}</Field>
        <Field label="製品名">{definitionName(row)}</Field>
        <Field label="購入のリンク" wide>
          <span className="url">{text(row.purchase_url)}</span>
        </Field>
        <Field label="マニュアルのリンク" wide>
          <span className="url">{text(row.manual_url)}</span>
        </Field>
        <Field label="大きさ（幅・奥行き・高さ）">{[row.width_cm, row.depth_cm, row.height_cm].map(formatCm).join('・')}</Field>
        {row.kind === 'cable' && <Field label="ケーブルの長さ">{formatCm(row.cable_length_cm)}</Field>}
        <Field label="メモ" wide>
          <span className="memo">{text(row.memo)}</span>
        </Field>
      </dl>
      <p className="review-port-count">{`ポート ${row.ports.length} 個`}</p>
      {row.ports.length > 0 && (
        <ul className="review-ports" aria-label="ポート">
          {row.ports.map((p, i) => (
            <li key={i}>
              {/* 利用者の文（名前、規格）は bdi で包む（右から左の制御文字で、後ろのアプリの文が逆さに見えないように） */}
              <bdi>{names[i]}</bdi>
              {`（${[shapeLabel(p.shape), genderLabel(p.gender), p.direction === 'none' ? '' : directionWord(p.shape, p.direction)]
                .filter((t) => t !== '')
                .join('・')}`}
              {p.standard !== '' && (
                <>
                  ・<bdi>{p.standard}</bdi>
                </>
              )}
              ）
            </li>
          ))}
        </ul>
      )}
      <Verdict publish={row.publish} />
      <div className="actions">
        {state !== 'published' && (
          <button type="button" className="primary" aria-disabled={busy ? true : undefined} onClick={() => void (!busy && onDecide(row, 'publish'))}>
            公開する
          </button>
        )}
        {state !== 'rejected' && (
          <button
            type="button"
            ref={opener}
            aria-expanded={open}
            aria-controls={open ? `${id}-reject` : undefined}
            aria-disabled={busy && !open ? true : undefined}
            onClick={() => {
              if (open) close()
              else if (!busy) setOpen(true)
            }}
          >
            公開しない
          </button>
        )}
      </div>
      {open && (
        <form id={`${id}-reject`} className="review-reject" onKeyDown={onKeyDown} onSubmit={(e) => void reject(e)} noValidate>
          <div className="field">
            <label htmlFor={`${id}-reason`}>公開しない理由</label>
            <textarea
              id={`${id}-reason`}
              ref={field}
              rows={2}
              maxLength={200}
              value={reason}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? `${id}-reason-error` : `${id}-reason-hint`}
              onChange={(e) => setReason(e.target.value)}
            />
            {fieldError ? (
              <p id={`${id}-reason-error`} role="alert" className="error">
                {fieldError}
              </p>
            ) : (
              <p id={`${id}-reason-hint`} className="small">
                持ち主に見せます。200 文字まで
              </p>
            )}
          </div>
          <div className="actions">
            <button type="submit" className="danger" aria-disabled={busy ? true : undefined}>
              公開しないと決める
            </button>
            <button type="button" onClick={close}>
              やめる
            </button>
          </div>
        </form>
      )}
    </article>
  )
}

// 「まとめて確認する」の止まった理由の文
function askErrorText(code: string): string {
  if (code === FAILED_IN_A_ROW) return 'Claude による確認が 3 回続けて失敗したので、止めました。しばらくしてから、試してください'
  return messageFor(code)
}

// 管理のモーダル（?m=review。設計書 5.16「管理の画面」）。管理者だけ（枠が、管理者でない人には開かない）。開いたときに読み込む
export default function ReviewModal() {
  const { close } = useModal()
  const client = useQueryClient()
  const reviewAi = useMe().data?.user?.review_ai === true
  const [state, setState] = useState<ReviewState>('pending')
  const [page, setPage] = useState(1)
  // 操作の知らせ（モーダルの中に出す。題名は利用者の文なので、文と分けて持つ）と、決めるときの誤り
  const [notice, setNotice] = useState<{ title: string; published: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 切り替えて読み込む間も、前の応答の件数を出す（行は出さない）
  const list = useQuery({ queryKey: reviewKeys.list(state, page), queryFn: () => listReview(state, page), placeholderData: (prev) => prev })
  const c = list.data?.counts ?? null
  const rows = list.isPlaceholderData ? undefined : list.data?.definitions
  const refresh = () =>
    Promise.all([client.invalidateQueries({ queryKey: reviewKeys.all }), client.invalidateQueries({ queryKey: definitionKeys.all })])

  // 知らせの所（決めた後・まとめての確認が終わった後に、焦点を置く。次の行の操作の上に置かない）
  const messages = useRef<HTMLDivElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)
  // 決めてから、一覧の取り直しが終わるまで（行が消えて下の行が詰まる間に、次の定義を押しまちがえないよう、操作を止める）
  const [settling, setSettling] = useState(false)

  const askAll = useAskAll({ onFinish: () => void refresh() })
  // 始めたら「止める」へ、終わったら知らせの所へ焦点（押したボタンが消えるので、焦点を落とさない）
  const wasRunning = useRef(false)
  useEffect(() => {
    if (askAll.running) stopButton.current?.focus()
    else if (wasRunning.current) messages.current?.focus()
    wasRunning.current = askAll.running
  }, [askAll.running])
  // 「まとめて確認する」を始めた（終わった後に、確認した数を知らせる）。1 件ずつ決めたら、その知らせに替える
  const [asked, setAsked] = useState(false)

  const decide = useMutation({
    mutationKey: [...reviewKeys.all, 'decide'],
    mutationFn: ({ row, decision, reason }: { row: ReviewRow; decision: 'publish' | 'reject'; reason?: string }) =>
      decideReview(row, decision, reason),
  })
  const busy = useIsMutating({ mutationKey: [...reviewKeys.all, 'decide'] }) > 0
  // 行の操作と「まとめて確認する」を止める間（送っている間と、その後の取り直しの間）
  const locked = busy || settling
  const onDecide: Decide = async (row, decision, reason) => {
    if (locked) return false
    setSettling(true)
    setAsked(false)
    setNotice(null)
    setError(null)
    let ok = false
    try {
      await decide.mutateAsync({ row, decision, reason })
      setNotice({ title: titleOf(row), published: decision === 'publish' })
      ok = true
    } catch (e) {
      const code = codeOf(e)
      // 見た後に、持ち主が直した：下で一覧を取り直す（この文は、この画面だけで使うので、共通の文の表に入れない）
      if (code === 'CHANGED') setError('持ち主が、内容を直しました。一覧を読み直して、もう一度、確かめてください')
      else if (code !== 'UNAUTHENTICATED') setError(messageFor(code))
    }
    await refresh().catch(() => undefined)
    setSettling(false)
    messages.current?.focus()
    return ok
  }

  const choose = (s: ReviewState) => {
    setState(s)
    setPage(1)
  }

  const shownCount = c ? c[state] : 0
  const status = askAll.running ? (
    askAll.stopping ? (
      'いまの 1 件の答えを待って、止めます'
    ) : (
      ''
    )
  ) : asked ? (
    `${askAll.total} 件中 ${askAll.done} 件を確認しました`
  ) : notice ? (
    <>
      「<bdi>{notice.title}</bdi>」を{notice.published ? '公開しました' : '公開しないと決めました'}
    </>
  ) : (
    ''
  )
  // 進みの文（読み上げの領域の中。文が変わったときだけ読まれる）
  const progress = askAll.waitingPrevious
    ? '前の確認の答えを待っています…'
    : askAll.collecting || (askAll.running && askAll.total === 0)
      ? '確認待ちを数えています…'
      : `${askAll.total} 件中 ${askAll.done} 件`

  return (
    <Modal title="管理" size="wide" busy={busy} onClose={close}>
      <div className="review">
        <div role="group" aria-label="状態" className="review-states">
          {REVIEW_STATES.map((s) => (
            <button key={s} type="button" aria-pressed={state === s} onClick={() => choose(s)}>
              {c ? `${STATE_LABEL[s]} ${c[s]} 件` : STATE_LABEL[s]}
            </button>
          ))}
        </div>

        {/* 動いている間は、確認待ちが 0 件になっても出したまま（「止める」と進みを消さない） */}
        {reviewAi && (askAll.running || (c !== null && c.pending > 0)) && (
          <div className="review-ask">
            {askAll.running ? (
              <>
                <p className="review-progress" aria-live="polite">
                  {progress}
                </p>
                <button type="button" ref={stopButton} aria-disabled={askAll.stopping ? true : undefined} onClick={askAll.stop}>
                  止める
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-disabled={locked ? true : undefined}
                onClick={() => {
                  if (locked) return
                  setAsked(true)
                  setNotice(null)
                  void askAll.start()
                }}
              >
                まとめて確認する
              </button>
            )}
          </div>
        )}
        <div ref={messages} tabIndex={-1} className="review-messages">
          {askAll.lastError && !askAll.running && (
            <p role="alert" className="error">
              {askErrorText(askAll.lastError)}
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <p role="status" className="small review-status">
            {status}
          </p>
        </div>

        {(list.isPending || list.isPlaceholderData) && <p>読み込み中…</p>}
        {list.isError && codeOf(list.error) !== 'UNAUTHENTICATED' && (
          <div role="alert" className="error">
            <p>{messageFor(codeOf(list.error))}</p>
            <button type="button" onClick={() => void list.refetch()} disabled={list.isFetching}>
              やり直す
            </button>
          </div>
        )}
        {rows && rows.length === 0 && <p className="empty">{EMPTY_TEXT[state]}</p>}
        {rows && rows.length > 0 && (
          <div className="review-rows">
            {rows.map((row) => (
              <Row key={`${row.id}-${row.publish.state}`} row={row} busy={locked} onDecide={onDecide} />
            ))}
          </div>
        )}
        {(page > 1 || shownCount > page * PAGE_SIZE) && (
          <div className="pager">
            {page > 1 && (
              <button type="button" onClick={() => setPage(page - 1)}>
                {`前の ${PAGE_SIZE} 件`}
              </button>
            )}
            {shownCount > page * PAGE_SIZE && (
              <button type="button" onClick={() => setPage(page + 1)}>
                {`次の ${PAGE_SIZE} 件`}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
