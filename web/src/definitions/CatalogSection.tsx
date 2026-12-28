import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent, type Ref } from 'react'
import { messageFor } from '../api/session'
import ModalLink from '../app/ModalLink'
import { useModalStack } from '../app/modalStack'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import IconButton from '../ui/IconButton'
import { IconAdd, IconImport, IconSearch } from '../ui/icons'
import { afterSave, copyDefinition, definitionKeys, searchCatalog, type CatalogParams } from './api'
import { formatDate, kindLabel, titleOf } from './format'
import KindIcon from './KindIcon'
import { KINDS, type Kind, type Summary } from './types'

// サーバの上限（DefinitionController::MAX_QUERY_LENGTH、MAX_PAGE）
const MAX_QUERY_LENGTH = 100
const MAX_PAGE = 100

// 語と種類の入力。「探す」で、条件を決める
function SearchForm({ initial, onSearch, inputRef }: { initial: CatalogParams; onSearch: (q: string, kind: Kind | '') => void; inputRef?: Ref<HTMLInputElement> }) {
  const id = useId()
  const [q, setQ] = useState(initial.q)
  const [kind, setKind] = useState<Kind | ''>(initial.kind)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(q.trim(), kind)
  }
  return (
    <form role="search" className="catalog-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor={`${id}-q`} className="field-label">
          探す言葉
        </label>
        <input ref={inputRef} id={`${id}-q`} type="search" value={q} maxLength={MAX_QUERY_LENGTH} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-kind`} className="field-label">
          種類
        </label>
        <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
          <option value="">すべて</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {kindLabel(k)}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="primary button-with-icon">
        <IconSearch aria-hidden="true" focusable="false" />
        探す
      </button>
    </form>
  )
}

type Props = {
  // 条件とページ（「定義」のモーダルが持つ。定義のモーダルを開いて戻ったときに、戻す）
  params: CatalogParams
  onParams: (params: CatalogParams) => void
  // 「探す言葉」の欄（自分の定義が 0 件のときの案内から、焦点を移す）
  inputRef?: Ref<HTMLInputElement>
}

// 「定義」のモーダルの「探して取り込む」：ほかの人の定義と汎用の定義を探す（汎用が先頭。並びはサーバが決める）。
// 言葉が空のときは、語なしの 1 ページ目（取り込まれた回数の多い順）。行に、題名（押すと内容のモーダル。「定義」のモーダルの上に積む）と、
// 取り込むボタン（置かずに、取り込むだけ）。取り込むと、自分の定義の一覧に現れ、行の印が「取り込み済み」に変わる（問い合わせを取り直す）
export default function CatalogSection({ params, onParams, inputRef }: Props) {
  const id = useId()
  const client = useQueryClient()
  const stack = useModalStack()
  const result = useQuery({ queryKey: definitionKeys.catalog(params), queryFn: () => searchCatalog(params) })
  const found = result.data?.definitions
  const [status, setStatus] = useState<string | null>(null)
  const copy = useMutation({
    mutationKey: definitionKeys.writing,
    mutationFn: (d: Summary) => copyDefinition(d.id),
    onSuccess: (saved, d) => {
      setStatus(`取り込みました：${titleOf(d)}`)
      void afterSave(client, saved)
    },
  })
  // 送っている最中は、もう 1 回は送らない
  const { busy, run } = useBusy()
  const take = (d: Summary) => {
    setStatus(null)
    copy.reset()
    void run(() => copy.mutateAsync(d))
  }
  const go = (next: CatalogParams) => {
    setStatus(null)
    onParams(next)
  }

  return (
    <div className="catalog-section">
      <SearchForm initial={params} inputRef={inputRef} onSearch={(q, kind) => go({ q, kind, page: 1 })} />
      <p role="status" className="def-panel-status small">
        {status ?? ''}
      </p>
      {copy.error && codeOf(copy.error) !== 'UNAUTHENTICATED' && (
        <p role="alert" className="error">
          {messageFor(codeOf(copy.error))}
        </p>
      )}
      {result.isPending && result.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {result.isError && codeOf(result.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(result.error))}</p>
          <button type="button" onClick={() => void result.refetch()} disabled={result.isFetching}>
            やり直す
          </button>
        </div>
      )}
      {found?.length === 0 && (
        <div className="empty">
          <p>見つかりません。自分で登録できます</p>
          <div className="actions">
            <IconButton icon={IconAdd} label="新しく登録する" showLabel onClick={() => stack({ kind: 'def-new' })} />
          </div>
        </div>
      )}
      {found && found.length > 0 && (
        <ul className="def-rows" aria-label="検索の結果">
          {found.map((d) => {
            const title = titleOf(d)
            const taken = !d.mine && d.my_copy_ids.length > 0
            // 行のメタ（同じ題名の行を見分ける手がかり。取り込む・開くの説明に結び付ける）
            const metaId = `${id}-meta-${d.id}`
            return (
              <li key={d.id}>
                <KindIcon kind={d.kind} />
                <span className="def-row-text">
                  <ModalLink to={{ kind: 'def', id: d.id }} stack className="def-row-title" title={title} aria-describedby={metaId}>
                    <span className="def-row-title-text">{title}</span>
                  </ModalLink>
                  <span className="def-row-meta small">
                    <span id={metaId}>
                      ポート {d.port_count}・{formatDate(d.updated_at)}・取り込み {d.import_count} 回
                    </span>
                    {d.generic && <span className="badge">汎用</span>}
                    {d.mine && <span className="badge">自分の定義</span>}
                    {taken && <span className="badge">取り込み済み</span>}
                  </span>
                </span>
                {!d.mine && !taken && <IconButton icon={IconImport} label={`${title}を取り込む`} busy={busy} describedBy={metaId} onClick={() => take(d)} />}
              </li>
            )
          })}
        </ul>
      )}
      {result.data && (params.page > 1 || result.data.has_more) && (
        <nav className="pager" aria-label="ページ">
          <button type="button" disabled={params.page <= 1} onClick={() => go({ ...params, page: params.page - 1 })}>
            前へ
          </button>
          <span className="small">{params.page} ページ目</span>
          <button
            type="button"
            disabled={!result.data.has_more || params.page >= MAX_PAGE}
            onClick={() => go({ ...params, page: params.page + 1 })}
          >
            次へ
          </button>
        </nav>
      )}
    </div>
  )
}
