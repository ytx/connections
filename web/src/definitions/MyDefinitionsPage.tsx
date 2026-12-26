import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { definitionKeys, listMine } from './api'
import { formatDate, genericMark, kindLabel, titleOf } from './format'

// 自分の定義の一覧（/definitions）
export default function MyDefinitionsPage() {
  const list = useQuery({ queryKey: definitionKeys.mine(), queryFn: listMine })
  const empty = list.data?.length === 0

  return (
    <>
      <div className="page-head">
        <h1>定義</h1>
        {/* 空のときは、下の案内に同じリンクがある */}
        {!empty && (
          <Link to="/definitions/new" className="button-link">
            新しく登録する
          </Link>
        )}
      </div>
      {list.isPending && list.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {list.isError && codeOf(list.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(list.error))}</p>
          <button type="button" onClick={() => list.refetch()} disabled={list.isFetching}>
            やり直す
          </button>
        </div>
      )}
      {empty && (
        <div className="empty">
          <p>まだ、定義がありません</p>
          <div className="actions">
            <Link to="/definitions/new" className="button-link">
              新しく登録する
            </Link>
            <Link to="/catalog" className="button-link">
              探す
            </Link>
          </div>
        </div>
      )}
      {list.data && list.data.length > 0 && (
        <ul className="def-list">
          {list.data.map((d) => (
            <li key={d.id}>
              <span className={`kind kind-${d.kind}`}>{kindLabel(d.kind)}</span>
              <Link to={`/definitions/${d.id}`} className="def-title">
                {titleOf(d)}
                {genericMark(d)}
              </Link>
              <span className="def-meta small">
                ポート {d.port_count}・{formatDate(d.updated_at)}
              </span>
              {/* 取り込み元との差分の画面へ */}
              {d.source?.has_update && (
                <Link to={`/definitions/${d.id}/merge?other=${d.source.id}`} className="badge">
                  更新があります
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
