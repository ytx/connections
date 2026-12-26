import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { afterDelete, afterSave, copyDefinition, definitionKeys, deleteDefinition, getDefinition, idFromParam } from './api'
import { directionWord } from './directionWords'
import { definitionName, formatCm, formatDate, genderLabel, kindLabel, titleOf } from './format'
import { portNames } from './portNames'
import { shapeLabel } from './portShapes'
import type { Copy, Detail, Port, Source } from './types'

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
  const navigate = useNavigate()
  const copy = useMutation({
    mutationFn: (target: number) => copyDefinition(target),
    onSuccess: (saved) => {
      // 先に写しの表示へ移ってから、関係する問い合わせ（この定義の取り込み済みの印、探す、一覧）を取り直す
      navigate(`/definitions/${saved.id}`)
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
        <button type="button" className="primary" onClick={start} disabled={busy}>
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
                  <Link to={`/definitions/${copyId}`} className="button-link">
                    {`写し${n}を開く`}
                  </Link>
                  <Link to={`/definitions/${copyId}/merge?other=${d.id}`} className="button-link">
                    {`写し${n}に、この定義の内容を取り込む`}
                  </Link>
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={start} disabled={busy}>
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
      <h2 id="def-source-heading">取り込み元</h2>
      <div className="actions">
        <Link to={`/definitions/${source.id}`}>取り込み元の定義を開く</Link>
        {source.has_update && <span className="badge">更新があります</span>}
        <Link to={`/definitions/${id}/merge?other=${source.id}`} className="button-link">
          更新を確かめる
        </Link>
      </div>
    </section>
  )
}

// 自分の定義から作られた写し（ほかの人の写し。持ち主は出さない）
function CopyList({ id, copies }: { id: number; copies: Copy[] }) {
  return (
    <section className="def-section" aria-labelledby="def-copies-heading">
      <h2 id="def-copies-heading">この定義から作られた写し</h2>
      <ul className="def-list">
        {copies.map((c) => (
          <li key={c.id}>
            <span className="def-meta small">
              版 {c.version}・ポート {c.port_count}・{formatDate(c.updated_at)}
            </span>
            <Link to={`/definitions/${id}/merge?other=${c.id}`} className="button-link">
              この写しの内容を取り込む
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// 定義の表示（/definitions/:id）。取り込み元や写しへのリンクで、同じ部品のまま別の定義に移るので、
// 削除の確認などが前の定義のまま残らないよう、id ごとに作り直す
export default function DefinitionPage() {
  const raw = useParams().id
  return <DefinitionView key={raw} raw={raw} />
}

function DefinitionView({ raw }: { raw: string | undefined }) {
  const id = idFromParam(raw)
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
  // 実物がある定義は消せない（サーバも 409 で断る）。消すボタンの代わりに、数と手順を出す
  const itemCount = d.item_count ?? 0
  return (
    <article>
      <h1 className="def-heading">{titleOf(d)}</h1>
      {d.generic && (
        <p className="def-badges">
          <span className="badge">汎用</span>
        </p>
      )}
      {d.mine && (
        <div className="actions">
          <Link to={`/definitions/${d.id}/edit`} className="button-link">
            変更する
          </Link>
          {!confirming && itemCount === 0 && (
            <button type="button" className="danger-outline" onClick={() => setConfirming(true)}>
              削除する
            </button>
          )}
        </div>
      )}
      {d.mine && itemCount > 0 && (
        <p className="small">{`この定義の実物が ${itemCount} 個あります。実物を消すと、定義を消せます`}</p>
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
      {!d.mine && <ImportActions d={d} />}
      {d.mine && d.source && <SourceBox id={d.id} source={d.source} />}
      <Fields d={d} />
      <h2>ポート</h2>
      <PortList ports={d.ports} />
      {d.mine && d.copies.length > 0 && <CopyList id={d.id} copies={d.copies} />}
    </article>
  )
}
