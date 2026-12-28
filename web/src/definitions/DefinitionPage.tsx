import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { messageFor } from '../api/session'
import ModalLink from '../app/ModalLink'
import { isStacked } from '../app/modalStack'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { useModal } from '../app/useModal'
import IconButton from '../ui/IconButton'
import { IconDelete, IconEdit, IconImport } from '../ui/icons'
import Modal from '../ui/Modal'
import {
  afterDelete,
  afterPublish,
  afterSave,
  copyDefinition,
  definitionKeys,
  deleteDefinition,
  getDefinition,
  publishDefinition,
  unpublishDefinition,
} from './api'
import { tellBehind } from './behindNotice'
import { DEF_NOTICE, useTakenState } from './draft'
import { directionWord } from './directionWords'
import { definitionName, formatCm, formatDate, genderLabel, kindLabel, titleOf } from './format'
import { portNames } from './portNames'
import { shapeLabel } from './portShapes'
import type { Copy, Detail, Port, Publish, PublishState, Source } from './types'

// ポートの表（表示名、形、オスとメス、向き、規格）。名前の無いポートは、形と向きから作った名前で出す
export function PortList({ ports }: { ports: Port[] }) {
  if (ports.length === 0) return <p className="small">ポートはありません</p>
  const names = portNames(ports)
  return (
    <div className="table-wrap">
      <table className="port-table">
        <thead>
          <tr>
            <th scope="col">表示名</th>
            <th scope="col">形</th>
            <th scope="col">オスとメス</th>
            <th scope="col" className="nowrap">
              向き
            </th>
            <th scope="col">規格</th>
          </tr>
        </thead>
        <tbody>
          {ports.map((p, i) => (
            <tr key={p.port_key}>
              <td>{names[i]}</td>
              <td>{shapeLabel(p.shape)}</td>
              <td>{genderLabel(p.gender)}</td>
              <td className="nowrap">{p.direction === 'none' ? '—' : directionWord(p.shape, p.direction)}</td>
              <td>{p.standard || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// 無い定義（ほかの人の隠した定義を含む）。どれも同じ文（あることを教えない）。閉じるのは、見出しの閉じるボタン
export function DefinitionNotFound() {
  const { close } = useModal()
  return (
    <Modal title="定義が見つかりません" onClose={close}>
      <p>消されたか、見られない定義です。閉じると、図に戻ります</p>
    </Modal>
  )
}

// リンクは http:// か https:// で始まるときだけ。ほかは文字のまま出す
function UrlValue({ url }: { url: string | null }) {
  if (!url) return <>—</>
  if (!/^https?:\/\//i.test(url)) return <span className="url">{url}</span>
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="url">
      {url}
    </a>
  )
}

function Fields({ d }: { d: Detail }) {
  const rows: [string, ReactNode][] = [
    ['種類', kindLabel(d.kind)],
    // 製品名が空なら、型番（設計書 5.2）
    ['製品名', definitionName(d)],
    ['メーカー', d.maker || '—'],
    ['型番', d.model || '—'],
    ['購入のリンク', <UrlValue key="purchase" url={d.purchase_url} />],
    ['マニュアルのリンク', <UrlValue key="manual" url={d.manual_url} />],
    ['幅', formatCm(d.width_cm)],
    ['奥行き', formatCm(d.depth_cm)],
    ['高さ', formatCm(d.height_cm)],
    ...(d.kind === 'cable' ? ([['ケーブルの長さ', formatCm(d.cable_length_cm)]] as [string, ReactNode][]) : []),
    ['版番号', d.version],
    ['直した日', formatDate(d.updated_at)],
    ['取り込まれた回数', `${d.import_count} 回`],
  ]
  return (
    <dl className="def-fields">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
      <div className="wide">
        <dt>メモ</dt>
        <dd className="memo">{d.memo || '—'}</dd>
      </div>
    </dl>
  )
}

// ほかの人の定義を取り込む（自分の写しを作る）。写しを持っていれば、写しと差分の画面へのリンクも出す。
// 写しが 2 つ以上なら、リンクの名前に番号を付けて区別する
function ImportActions({ d }: { d: Detail }) {
  const client = useQueryClient()
  const { swap } = useModal()
  const copy = useMutation({
    mutationKey: definitionKeys.writing,
    mutationFn: (target: number) => copyDefinition(target),
    onSuccess: (saved) => {
      // 先に写しの内容のモーダルへ移ってから、関係する問い合わせ（この定義の取り込み済みの印、探す、一覧、図）を取り直す
      swap({ kind: 'def', id: saved.id })
      void afterSave(client, saved)
    },
  })
  // 送っている最中は、もう 1 回は送らない（useBusy の ref で、描き直しの前の 2 回目も止める）
  const { busy, run } = useBusy()
  const start = () => void run(() => copy.mutateAsync(d.id))
  const ids = d.my_copy_ids
  return (
    <div className="import-box">
      {copy.error && codeOf(copy.error) !== 'UNAUTHENTICATED' && (
        <p role="alert" className="error">
          {messageFor(codeOf(copy.error))}
        </p>
      )}
      {ids.length === 0 ? (
        <button type="button" className="primary button-with-icon" onClick={start} aria-disabled={busy ? true : undefined}>
          <IconImport aria-hidden="true" focusable="false" />
          取り込む
        </button>
      ) : (
        <>
          <p>この定義は、取り込み済みです</p>
          <ul className="copy-links">
            {ids.map((copyId, i) => {
              const n = ids.length > 1 ? ` ${i + 1} ` : ''
              return (
                <li key={copyId} className="actions">
                  <ModalLink to={{ kind: 'def', id: copyId }} className="button-link">
                    {`写し${n}を開く`}
                  </ModalLink>
                  <ModalLink to={{ kind: 'def-merge', id: copyId }} extra={{ other: d.id }} className="button-link">
                    {`写し${n}に、この定義の内容を取り込む`}
                  </ModalLink>
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={start} aria-disabled={busy ? true : undefined}>
            もう 1 つ写しを作る
          </button>
        </>
      )}
    </div>
  )
}

// 自分の定義の取り込み元
function SourceBox({ id, source }: { id: number; source: Source }) {
  return (
    <section className="def-section" aria-labelledby="def-source-heading">
      <h3 id="def-source-heading">取り込み元</h3>
      <div className="actions">
        <ModalLink to={{ kind: 'def', id: source.id }}>取り込み元の定義を開く</ModalLink>
        {source.has_update && <span className="badge">更新があります</span>}
        <ModalLink to={{ kind: 'def-merge', id }} extra={{ other: source.id }} className="button-link">
          更新を確かめる
        </ModalLink>
      </div>
    </section>
  )
}

// 自分の定義から作られた写し（ほかの人の写し。持ち主は出さない）
function CopyList({ id, copies }: { id: number; copies: Copy[] }) {
  return (
    <section className="def-section" aria-labelledby="def-copies-heading">
      <h3 id="def-copies-heading">この定義から作られた写し</h3>
      <ul className="def-list">
        {copies.map((c) => (
          <li key={c.id}>
            <span className="def-meta small">
              版 {c.version}・ポート {c.port_count}・{formatDate(c.updated_at)}
            </span>
            <ModalLink to={{ kind: 'def-merge', id }} extra={{ other: c.id }} className="button-link">
              この写しの内容を取り込む
            </ModalLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

// 「みんなに公開する」の下に添える文（設計書 5.16）
const PUBLISH_NOTE = 'メモとリンクも、ほかの人に見えます。確認のために、内容を Anthropic の Claude に送ります'
const SAME_AS_SOURCE_TEXT = '取り込み元と同じ内容です。変えてから、公開できます'
const STATE_TEXT: Record<Exclude<PublishState, 'rejected'>, string> = {
  private: '公開していません',
  pending: '確認を待っています',
  published: '公開中です',
  held: '管理者が確認します',
}

// 自分の定義の「公開」の節（設計書 5.16「定義の公開」）。状態の文と、状態ごとのボタン。
// - 公開していない：「みんなに公開する」。取り込んだまま変えていない写し（取り込み元が見えて、版番号が 1）は、ボタンの代わりに文。
//   取り込み元が見えない（公開をやめた、消えた）写しは前もって見分けられないので、押した後の 409 SAME_AS_SOURCE で、文に替える
// - 確認待ち・公開中・人が見る：「公開をやめる」。人が見る、の理由（Claude の途中の答え）は、持ち主には出さない
// - 公開しない：理由と「内容を直すと、もう一度、公開を申し込めます」。ボタンは出さない（直すと、公開していない、に戻る）
function PublishBox({ d, publish, refetch }: { d: Detail; publish: Publish; refetch: () => void }) {
  const client = useQueryClient()
  const noteId = useId()
  const headingId = useId()
  const [sameAsSource, setSameAsSource] = useState(false)
  const [done, setDone] = useState('')
  const action = useMutation({
    mutationKey: definitionKeys.writing,
    mutationFn: (to: 'publish' | 'unpublish') => (to === 'publish' ? publishDefinition(d.id) : unpublishDefinition(d.id)),
    onMutate: () => setDone(''),
    onSuccess: (saved, to) => {
      setDone(to === 'publish' ? '公開を申し込みました' : '公開をやめました')
      void afterPublish(client, saved)
    },
    onError: (e) => {
      const code = codeOf(e)
      if (code === 'SAME_AS_SOURCE') setSameAsSource(true)
      // ほかの画面で状態が変わっているかもしれないので、読み直す
      else if (code !== 'UNAUTHENTICATED') refetch()
    },
  })
  const { busy, run } = useBusy()
  const send = (to: 'publish' | 'unpublish') => void run(() => action.mutateAsync(to).catch(() => undefined))
  const code = action.error ? codeOf(action.error) : null
  const { state, reason } = publish
  const same = sameAsSource || (d.source !== null && d.version === 1)
  return (
    <section className="def-section def-publish" aria-labelledby={headingId}>
      <h3 id={headingId}>公開</h3>
      {state === 'rejected' ? (
        <>
          <p>{reason ? `公開されませんでした：${reason}` : '公開されませんでした'}</p>
          <p className="small">内容を直すと、もう一度、公開を申し込めます</p>
        </>
      ) : (
        <p>{STATE_TEXT[state]}</p>
      )}
      {state === 'private' &&
        (same ? (
          <p className="small">{SAME_AS_SOURCE_TEXT}</p>
        ) : (
          <>
            <div className="actions">
              <button type="button" className="primary" aria-describedby={noteId} aria-disabled={busy ? true : undefined} onClick={() => send('publish')}>
                みんなに公開する
              </button>
            </div>
            <p id={noteId} className="small">
              {PUBLISH_NOTE}
            </p>
          </>
        ))}
      {(state === 'pending' || state === 'published' || state === 'held') && (
        <div className="actions">
          <button type="button" aria-disabled={busy ? true : undefined} onClick={() => send('unpublish')}>
            公開をやめる
          </button>
        </div>
      )}
      {code !== null && code !== 'SAME_AS_SOURCE' && code !== 'UNAUTHENTICATED' && (
        <p role="alert" className="error">
          {messageFor(code)}
        </p>
      )}
      <p role="status" className="small">
        {done}
      </p>
    </section>
  )
}

// 定義の内容のモーダル（?m=def:{id}）。取り込み元や写しへのリンクで、同じ部品のまま別の定義に移るので、
// 削除の確認などが前の定義のまま残らないよう、id ごとに作り直す
export default function DefinitionModal({ id }: { id: number }) {
  return <DefinitionView key={id} id={id} />
}

function DefinitionView({ id }: { id: number }) {
  const client = useQueryClient()
  const { close } = useModal()
  // 知らせを出す図の道（モーダルを閉じると、この道に戻る）と、「定義」のモーダルの上に積んで開いたか（閉じると、そこへ戻る）
  const { pathname, state } = useLocation()
  const stacked = isStacked(state)
  const [confirming, setConfirming] = useState(false)
  // 登録のモーダルの「保存して置く」で、保存は通り、置けなかった理由（履歴の state で受け取る。読んだ後は消す）
  const taken = useTakenState(DEF_NOTICE)
  const placeFailed = typeof taken === 'string' ? taken : null
  // 消し終えた（モーダルを閉じている途中）。取り直して「見つかりません」を出さないよう、問い合わせを止める
  const [deleted, setDeleted] = useState(false)
  const detail = useQuery({
    queryKey: definitionKeys.detail(id),
    queryFn: () => getDefinition(id),
    enabled: !deleted,
  })
  const remove = useMutation({
    mutationKey: definitionKeys.writing,
    mutationFn: (target: number) => deleteDefinition(target),
    onSuccess: (_, target) => {
      // モーダルを閉じて、知らせは戻った先（「定義」のモーダルの、自分の定義の一覧）に出す。消した定義の結果を捨て、一覧などを取り直す。
      // 「定義」のモーダルから開いたのでなければ（「詳細」のリンクなど）、戻る先に一覧が無いので、書かない
      setDeleted(true)
      if (stacked) tellBehind(detail.data ? `「${titleOf(detail.data)}」を消しました` : '定義を消しました', pathname)
      close()
      void afterDelete(client, target)
    },
  })
  // 送っている間（消す、取り込む）は、閉じない
  const busy = useIsMutating({ mutationKey: definitionKeys.writing }) > 0
  const cancelRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  // 確かめを開いたら「やめる」へ、閉じたら「定義を消す」へ焦点
  const shownConfirm = useRef(false)
  useEffect(() => {
    if (confirming) cancelRef.current?.focus()
    else if (shownConfirm.current) deleteRef.current?.focus()
    shownConfirm.current = confirming
  }, [confirming])

  if (detail.isError && codeOf(detail.error) === 'NOT_FOUND') return <DefinitionNotFound />
  if (detail.isError) {
    if (codeOf(detail.error) === 'UNAUTHENTICATED') return null
    return (
      <Modal title="定義" size="wide" onClose={close}>
        <div role="alert" className="error">
          <p>{messageFor(codeOf(detail.error))}</p>
          <button type="button" onClick={() => detail.refetch()} disabled={detail.isFetching}>
            やり直す
          </button>
        </div>
      </Modal>
    )
  }
  if (!detail.data) {
    return (
      <Modal title="定義" size="wide" onClose={close}>
        <p>読み込み中…</p>
      </Modal>
    )
  }

  const d = detail.data
  const removeFailed = remove.error && codeOf(remove.error) !== 'UNAUTHENTICATED'
  // 実物がある定義は消せない（サーバも 409 で断る）。消すボタンの代わりに、数と手順を出す
  const itemCount = d.item_count ?? 0
  return (
    <Modal title={titleOf(d)} size="wide" busy={busy} onClose={close}>
      {placeFailed && (
        <p role="alert" className="error">
          {placeFailed}
        </p>
      )}
      <article className="def-detail">
        {d.generic && (
          <p className="def-badges">
            <span className="badge">汎用</span>
          </p>
        )}
        {d.mine && (
          <div className="actions">
            {/* 変更と削除は、アイコンと文字（モーダルの上の、1 つずつの操作。アイコンだけより、伝わるため）。確かめのボタンは文字 */}
            <ModalLink to={{ kind: 'def-edit', id: d.id }} className="icon-button icon-button-labeled">
              <IconEdit aria-hidden="true" focusable="false" />
              <span>変更する</span>
            </ModalLink>
            {!confirming && itemCount === 0 && (
              <IconButton ref={deleteRef} icon={IconDelete} label="定義を消す" showLabel danger onClick={() => setConfirming(true)} />
            )}
          </div>
        )}
        {d.mine && itemCount > 0 && (
          <p className="small">{`この定義の実物が ${itemCount} 個あります。実物を消すと、定義を消せます`}</p>
        )}
        {d.mine && confirming && (
          <div
            className="confirm"
            onKeyDown={(e) => {
              // Esc は確かめだけを閉じる（モーダルは閉じない）
              if (e.key === 'Escape' && !remove.isPending) {
                e.preventDefault()
                setConfirming(false)
              }
            }}
          >
            <p>この定義を消します。元に戻せません</p>
            {removeFailed && (
              <p role="alert" className="error">
                {messageFor(codeOf(remove.error))}
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (!remove.isPending) remove.mutate(d.id)
                }}
                aria-disabled={remove.isPending ? true : undefined}
              >
                削除を確定する
              </button>
              <button
                type="button"
                ref={cancelRef}
                onClick={() => {
                  if (!remove.isPending) setConfirming(false)
                }}
                aria-disabled={remove.isPending ? true : undefined}
              >
                やめる
              </button>
            </div>
          </div>
        )}
        {d.mine && !d.generic && d.publish && <PublishBox d={d} publish={d.publish} refetch={() => void detail.refetch()} />}
        {!d.mine && <ImportActions d={d} />}
        {d.mine && d.source && <SourceBox id={d.id} source={d.source} />}
        <Fields d={d} />
        <h3>ポート</h3>
        <PortList ports={d.ports} />
        {d.mine && d.copies.length > 0 && <CopyList id={d.id} copies={d.copies} />}
      </article>
    </Modal>
  )
}
