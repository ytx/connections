import { useQuery } from '@tanstack/react-query'
import { useEffect, useId } from 'react'
import { useLocation } from 'react-router'
import { messageFor } from '../api/session'
import ModalLink from '../app/ModalLink'
import { useModalStack } from '../app/modalStack'
import { codeOf } from '../app/queryClient'
import IconButton from '../ui/IconButton'
import { IconAdapter, IconAdd, IconCable, IconDevice, IconList, IconPublished, type IconType } from '../ui/icons'
import { definitionKeys, listMine } from './api'
import { registerBehindPresenter, showBehind, useBehindNotice, useShownBehind } from './behindNotice'
import { formatDate, genericMark, kindLabel, matchesQuery, titleOf } from './format'
import KindIcon from './KindIcon'
import { KINDS, type Kind } from './types'

// 自分の定義の絞り込み（言葉と種類）。「定義」のモーダルが持つ（定義のモーダルを開いて戻ったときに、戻す）
export type MineFilter = { query: string; kind: Kind | '' }

type Props = {
  filter: MineFilter
  onFilter: (filter: MineFilter) => void
  // 定義が 0 件のときの案内「ほかの人の定義を探す」（「探して取り込む」の欄へ、焦点を移す）
  onFindOthers: () => void
}

const KIND_ICONS: Record<Kind, IconType> = { device: IconDevice, cable: IconCable, adapter: IconAdapter }

// 「定義」のモーダルの、自分の定義の一覧（語と種類で絞る）。行に、種類のアイコン、題名（押すと内容のモーダル。「定義」のモーダルの上に積み、
// 閉じると戻る）、公開中の印、「更新があります」。上に「新しく登録する」（登録のモーダル。これも積む）。
// 置くのは、一覧の上の入力から（設計書 5.17）。ここでは置かない
export default function DefinitionsSection({ filter, onFilter, onFindOthers }: Props) {
  const id = useId()
  const stack = useModalStack()
  const { pathname } = useLocation()
  const mine = useQuery({ queryKey: definitionKeys.mine(), queryFn: listMine })
  const { query, kind } = filter
  // 定義のモーダルから戻った後の知らせ（定義を消しました）。この一覧が作られた後（戻った「定義」のモーダルの中）に出す
  // （作られる前に文を入れると、読み上げられない）。作り直すと消す（1 度だけ出す）
  const pending = useBehindNotice()
  const behind = useShownBehind()
  useEffect(() => {
    if (pending !== null) showBehind(pathname)
  }, [pending, pathname])
  useEffect(() => registerBehindPresenter(), [])
  const empty = mine.data?.length === 0
  const openNew = () => stack({ kind: 'def-new' })

  const shown = mine.data?.filter((d) => (kind === '' || d.kind === kind) && matchesQuery(d, query)) ?? []
  // 種類の切り替え。「すべて」はアイコンと文字、3 つの種類はアイコンだけ（名前と title は種類の名前。下の一覧の行の印と同じアイコン）。
  // 幅 360 px のパネルで 1 行に収めるため
  const kindButton = (k: Kind | '') => (
    <IconButton
      key={k || 'all'}
      icon={k === '' ? IconList : KIND_ICONS[k]}
      label={k === '' ? 'すべて' : kindLabel(k)}
      showLabel={k === ''}
      pressed={kind === k}
      onClick={() => onFilter({ ...filter, kind: k })}
    />
  )

  return (
    <div className="def-panel">
      <p role="status" className="def-panel-status small">
        {behind ?? ''}
      </p>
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
            <IconButton icon={IconAdd} label="新しく登録する" showLabel onClick={openNew} />
            <button type="button" onClick={onFindOthers}>
              ほかの人の定義を探す
            </button>
          </div>
        </div>
      )}
      {mine.data && mine.data.length > 0 && (
        <>
          <div className="actions def-panel-new">
            <IconButton icon={IconAdd} label="新しく登録する" showLabel onClick={openNew} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-query`}>定義を語で絞る</label>
            <input id={`${id}-query`} type="search" value={query} onChange={(e) => onFilter({ ...filter, query: e.target.value })} />
          </div>
          <div role="group" aria-label="定義を種類で絞る" className="def-kinds">
            {kindButton('')}
            {KINDS.map((k) => kindButton(k))}
          </div>
          {shown.length === 0 ? (
            <p className="small">当てはまる定義がありません</p>
          ) : (
            <ul className="def-rows" aria-label="自分の定義">
              {shown.map((d) => {
                const title = `${titleOf(d)}${genericMark(d)}`
                // 行のメタ（同じ題名の行を見分ける手がかり。開くの説明に結び付ける）
                const metaId = `${id}-meta-${d.id}`
                return (
                  <li key={d.id}>
                    <KindIcon kind={d.kind} />
                    <span className="def-row-text">
                      <ModalLink to={{ kind: 'def', id: d.id }} stack className="def-row-title" title={title} aria-describedby={metaId}>
                        <span className="def-row-title-text">{title}</span>
                      </ModalLink>
                      <span className="def-row-meta small">
                        {/* 公開中の印（ほかの状態は、行に出さない。内容のモーダルに出す） */}
                        {d.publish?.state === 'published' && (
                          <span role="img" aria-label="公開中" title="公開中" className="def-row-published">
                            <IconPublished aria-hidden="true" focusable="false" />
                          </span>
                        )}
                        <span id={metaId}>
                          ポート {d.port_count}・{formatDate(d.updated_at)}
                        </span>
                        {/* 取り込み元との差分のモーダルへ。名前は行ごとに違える（見える文字を含める。声で押す人のため） */}
                        {d.source?.has_update && (
                          <ModalLink
                            to={{ kind: 'def-merge', id: d.id }}
                            stack
                            extra={{ other: d.source.id }}
                            className="badge def-row-update"
                            aria-label={`${title}に更新があります。差分を確かめる`}
                          >
                            更新があります
                          </ModalLink>
                        )}
                      </span>
                    </span>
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
