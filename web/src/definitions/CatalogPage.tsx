import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { catalogSearch, definitionKeys, searchCatalog, type CatalogParams } from './api'
import { formatDate, kindLabel, titleOf } from './format'
import { KINDS, type Kind } from './types'

// サーバの上限（DefinitionController::MAX_QUERY_LENGTH、MAX_PAGE）
const MAX_QUERY_LENGTH = 100
const MAX_PAGE = 100

// URL の問い合わせから、探す条件を読む。正しくない種類は「すべて」、正しくないページは 1
function paramsFrom(search: URLSearchParams): CatalogParams {
  const kind = search.get('kind') ?? ''
  const page = search.get('page') ?? ''
  return {
    q: search.get('q') ?? '',
    kind: (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : '',
    page: /^[1-9]\d{0,2}$/.test(page) && Number(page) <= MAX_PAGE ? Number(page) : 1,
  }
}

// 語と種類の入力。URL が変わったら（戻るボタンなど）、作り直して URL の値にする
function SearchForm({ initial, onSearch }: { initial: CatalogParams; onSearch: (q: string, kind: Kind | '') => void }) {
  const [q, setQ] = useState(initial.q)
  const [kind, setKind] = useState<Kind | ''>(initial.kind)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(q.trim(), kind)
  }
  return (
    <form role="search" className="catalog-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="catalog-q" className="field-label">
          探す言葉
        </label>
        <input
          id="catalog-q"
          type="search"
          value={q}
          maxLength={MAX_QUERY_LENGTH}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="catalog-kind" className="field-label">
          種類
        </label>
        <select id="catalog-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind | '')}>
          <option value="">すべて</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {kindLabel(k)}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="primary">
        探す
      </button>
    </form>
  )
}

// 定義を探す（/catalog）。語、種類、ページは URL に持つ（戻るボタンと再読み込みで、同じ結果になる）
export default function CatalogPage() {
  const [search, setSearch] = useSearchParams()
  const params = paramsFrom(search)
  const result = useQuery({ queryKey: definitionKeys.catalog(params), queryFn: () => searchCatalog(params) })
  const go = (next: CatalogParams) => setSearch(catalogSearch(next))
  const found = result.data?.definitions

  return (
    <>
      <h1>探す</h1>
      <SearchForm
        key={search.toString()}
        initial={params}
        onSearch={(q, kind) => go({ q, kind, page: 1 })}
      />
      {result.isPending && result.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {result.isError && codeOf(result.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(result.error))}</p>
          <button type="button" onClick={() => result.refetch()} disabled={result.isFetching}>
            やり直す
          </button>
        </div>
      )}
      {found?.length === 0 && (
        <div className="empty">
          <p>見つかりません。自分で登録できます</p>
          <div className="actions">
            <Link to="/definitions/new" className="button-link">
              新しく登録する
            </Link>
          </div>
        </div>
      )}
      {found && found.length > 0 && (
        <ul className="def-list" aria-label="検索の結果">
          {found.map((d) => (
            <li key={d.id}>
              <span className={`kind kind-${d.kind}`}>{kindLabel(d.kind)}</span>
              <Link to={`/definitions/${d.id}`} className="def-title">
                {titleOf(d)}
              </Link>
              <span className="def-meta small">
                ポート {d.port_count}・{formatDate(d.updated_at)}・取り込み {d.import_count} 回
              </span>
              {d.generic && <span className="badge">汎用</span>}
              {d.mine && <span className="badge">自分の定義</span>}
              {!d.mine && d.my_copy_ids.length > 0 && <span className="badge">取り込み済み</span>}
            </li>
          ))}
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
            disabled={!result.data.has_more}
            onClick={() => go({ ...params, page: params.page + 1 })}
          >
            次へ
          </button>
        </nav>
      )}
    </>
  )
}
