import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { messageFor } from '../../api/session'
import ModalLink from '../../app/ModalLink'
import { codeOf } from '../../app/queryClient'
import { useModal } from '../../app/useModal'
import { unplacedText, type Outcome } from '../../places/outcome'
import IconButton from '../../ui/IconButton'
import { IconAdapter, IconAdd, IconCable, IconDevice, IconList, type IconType } from '../../ui/icons'
import { definitionKeys, listMine } from '../api'
import { tellBehind, useBehindNotice } from '../behindNotice'
import { formatDate, genericMark, kindLabel, matchesQuery, titleOf } from '../format'
import KindIcon from '../KindIcon'
import { KINDS, type Kind, type Summary } from '../types'

export type PlaceProps = {
  // 置く（結線図は、いま見えている所の真ん中。配置図は、いまの部屋の真ん中）
  onPlace: (d: Summary) => Promise<Outcome>
  // 送っている最中（置くボタンを aria-disabled にする）
  busy: boolean
  // 置けない定義の理由（配置図のケーブル）。null なら置ける
  cannotPlace?: (d: Summary) => string | null
}

type Props = PlaceProps & {
  // 定義が 0 件のときの案内「探して取り込む」（「探して取り込む」の節を開いて、焦点を移す）
  onFindOthers: () => void
}

const KIND_ICONS: Record<Kind, IconType> = { device: IconDevice, cable: IconCable, adapter: IconAdapter }

// 「定義から置く」の中身：自分の定義の一覧（語と種類で絞る）。行に、種類のアイコン、題名（押すと内容のモーダル）、置くボタン。
// 上に「新しく登録する」（登録のモーダル）。置いた後も、続けて置けるよう、絞り込みは残す
export default function DefinitionsSection({ onPlace, busy, cannotPlace, onFindOthers }: Props) {
  const id = useId()
  const { open } = useModal()
  const mine = useQuery({ queryKey: definitionKeys.mine(), queryFn: listMine })
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Kind | ''>('')
  // 置いたことの知らせと、置けなかったときの文
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 定義のモーダルが閉じた後の知らせ（定義を消しました）
  const behind = useBehindNotice()
  const empty = mine.data?.length === 0

  const place = async (d: Summary) => {
    setStatus(null)
    setError(null)
    tellBehind(null)
    const outcome = await onPlace(d)
    if (outcome.ok) setStatus(`置きました：${titleOf(d)}`)
    else if (!outcome.closed) setError(unplacedText(outcome))
  }

  const shown = mine.data?.filter((d) => (kind === '' || d.kind === kind) && matchesQuery(d, query)) ?? []
  const kindButton = (k: Kind | '') => (
    <IconButton
      key={k || 'all'}
      icon={k === '' ? IconList : KIND_ICONS[k]}
      label={k === '' ? 'すべて' : kindLabel(k)}
      showLabel
      pressed={kind === k}
      onClick={() => setKind(k)}
    />
  )

  return (
    <div className="def-panel">
      <p role="status" className="def-panel-status small">
        {status ?? behind ?? ''}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {mine.isPending && mine.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {mine.isError && codeOf(mine.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(mine.error))}</p>
          <button type="button" onClick={() => void mine.refetch()} disabled={mine.isFetching}>
            やり直す
          </button>
        </div>
      )}
      {empty && (
        <div className="empty def-empty">
          <p>まだ、定義がありません。新しく登録するか、ほかの人の定義を探して取り込んでください</p>
          <div className="actions">
            <IconButton icon={IconAdd} label="新しく登録する" showLabel onClick={() => open({ kind: 'def-new' })} />
            <button type="button" onClick={onFindOthers}>
              探して取り込む
            </button>
          </div>
        </div>
      )}
      {mine.data && mine.data.length > 0 && (
        <>
          <div className="actions def-panel-new">
            <IconButton icon={IconAdd} label="新しく登録する" showLabel onClick={() => open({ kind: 'def-new' })} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-query`}>定義を語で絞る</label>
            <input id={`${id}-query`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div role="group" aria-label="種類で絞る" className="def-kinds">
            {kindButton('')}
            {KINDS.map((k) => kindButton(k))}
          </div>
          {shown.length === 0 ? (
            <p className="small">当てはまる定義がありません</p>
          ) : (
            <ul className="def-rows" aria-label="自分の定義">
              {shown.map((d) => {
                const title = `${titleOf(d)}${genericMark(d)}`
                const reason = cannotPlace?.(d) ?? null
                return (
                  <li key={d.id}>
                    <KindIcon kind={d.kind} />
                    <span className="def-row-text">
                      <ModalLink to={{ kind: 'def', id: d.id }} className="def-row-title" title={title}>
                        {title}
                      </ModalLink>
                      <span className="def-row-meta small">
                        <span>
                          ポート {d.port_count}・{formatDate(d.updated_at)}
                        </span>
                        {/* 取り込み元との差分のモーダルへ */}
                        {d.source?.has_update && (
                          <ModalLink to={{ kind: 'def-merge', id: d.id }} extra={{ other: d.source.id }} className="badge">
                            更新があります
                          </ModalLink>
                        )}
                        {reason && <span>{reason}</span>}
                      </span>
                    </span>
                    {reason === null && <IconButton icon={IconAdd} label={`${title}を置く`} busy={busy} onClick={() => void place(d)} />}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
