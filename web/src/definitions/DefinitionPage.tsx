import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { afterDelete, definitionKeys, deleteDefinition, getDefinition, idFromParam } from './api'
import { formatCm, formatDate, genderLabel, kindLabel, titleOf } from './format'
import { shapeLabel } from './portShapes'
import type { Detail, Port } from './types'

// ポートの表（表示名、形、オスとメス、規格）
export function PortList({ ports }: { ports: Port[] }) {
  if (ports.length === 0) return <p className="small">ポートはありません</p>
  return (
    <div className="table-wrap">
      <table className="port-table">
        <thead>
          <tr>
            <th scope="col">表示名</th>
            <th scope="col">形</th>
            <th scope="col">オスとメス</th>
            <th scope="col">規格</th>
          </tr>
        </thead>
        <tbody>
          {ports.map((p) => (
            <tr key={p.port_key}>
              <td>{p.label}</td>
              <td>{shapeLabel(p.shape)}</td>
              <td>{genderLabel(p.gender)}</td>
              <td>{p.standard || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// 無い定義（見えない定義を含む）
export function DefinitionNotFound() {
  return (
    <section>
      <h1>見つかりません</h1>
      <p>
        <Link to="/definitions">定義の一覧へ</Link>
      </p>
    </section>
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
    ['製品名', d.name],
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

// 定義の表示（/definitions/:id）
export default function DefinitionPage() {
  const id = idFromParam(useParams().id)
  const client = useQueryClient()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const detail = useQuery({
    queryKey: definitionKeys.detail(id ?? 0),
    queryFn: () => getDefinition(id ?? 0),
    enabled: id !== null,
  })
  const remove = useMutation({
    mutationFn: (target: number) => deleteDefinition(target),
    onSuccess: (_, target) => {
      // 先に一覧へ移ってから、消した定義の結果を捨てる
      navigate('/definitions')
      void afterDelete(client, target)
    },
  })

  if (id === null || (detail.isError && codeOf(detail.error) === 'NOT_FOUND')) return <DefinitionNotFound />
  if (detail.isError) {
    if (codeOf(detail.error) === 'UNAUTHENTICATED') return null
    return (
      <div role="alert" className="error">
        <p>{messageFor(codeOf(detail.error))}</p>
        <button type="button" onClick={() => detail.refetch()} disabled={detail.isFetching}>
          やり直す
        </button>
      </div>
    )
  }
  if (!detail.data) return <p>読み込み中…</p>

  const d = detail.data
  const removeFailed = remove.error && codeOf(remove.error) !== 'UNAUTHENTICATED'
  return (
    <article>
      <h1 className="def-heading">{titleOf(d)}</h1>
      {d.mine && (
        <div className="actions">
          <Link to={`/definitions/${d.id}/edit`} className="button-link">
            変更する
          </Link>
          {!confirming && (
            <button type="button" className="danger-outline" onClick={() => setConfirming(true)}>
              削除する
            </button>
          )}
        </div>
      )}
      {d.mine && confirming && (
        <div className="confirm">
          <p>この定義を消します。元に戻せません</p>
          {removeFailed && (
            <p role="alert" className="error">
              {messageFor(codeOf(remove.error))}
            </p>
          )}
          <div className="actions">
            <button type="button" className="danger" onClick={() => remove.mutate(d.id)} disabled={remove.isPending}>
              削除を確定する
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={remove.isPending}>
              やめる
            </button>
          </div>
        </div>
      )}
      <Fields d={d} />
      <h2>ポート</h2>
      <PortList ports={d.ports} />
    </article>
  )
}
