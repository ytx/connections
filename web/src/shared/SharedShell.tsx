import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Outlet, useLocation, useParams } from 'react-router'
import { BarSlot } from '../app/AppShell'
import Logo from '../app/Logo'
import { codeOf } from '../app/queryClient'
import { GraphLoadFailed } from '../places/PlaceStatus'
import { PlaceBaseContext } from '../places/placePaths'
import { ReadOnlyContext } from '../places/readOnly'
import { getShared, sharedKeys } from './sharedApi'

// アプリの題名（web/index.html の <title> と同じ）。公開の画面を離れたら、これに戻す
const APP_TITLE = 'Connections'

// 開けないとき（404）の文。持ち主や場所があったかは、教えない
export const INVALID_TEXT = 'このリンクは、無効になったか、まちがっています'

export function InvalidLink({ alone = false }: { alone?: boolean }) {
  const body = (
    <p role="alert" className="error">
      {INVALID_TEXT}
    </p>
  )
  return alone ? <SharedFrame>{body}</SharedFrame> : body
}

// 開いている間、検索に載せない指定（<meta name="robots" content="noindex">）を足す。離れたら外す
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
}

// 上の帯（ロゴ、ページの道具の置き場、「読み取り専用」の印）と、ページ。☰ のメニューとモーダルは無い。
// ロゴはリンクにしない（公開の画面から、持ち主の画面や、外へ出る道を置かない）
function SharedFrame({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useNoIndex()
  return (
    <div className="app-shell">
      <header className="app-bar">
        <span className="app-bar-logo">
          <Logo size="full" />
          <Logo size="mark" />
        </span>
        <div className="app-bar-slot" ref={setSlot} />
        <span className="app-bar-readonly">読み取り専用</span>
      </header>
      <BarSlot.Provider value={slot}>
        <main className="app-main">{children}</main>
      </BarSlot.Provider>
    </div>
  )
}

// 公開リンクの画面の枠（設計書 5.19）。場所の内容を GET /api/shared/{合言葉} で読み、ページ（結線図・配置図）に渡す（Outlet の context）。
// 中のページは、読み取り専用（ReadOnlyContext）で、場所の中のリンクは /s/{合言葉}/…（PlaceBaseContext）。
// ページの題名は、場所の名前（図の骨組み Workspace が付ける題名より後に付ける。移るたびに付け直す）
export default function SharedShell() {
  const { token = '' } = useParams()
  const { pathname } = useLocation()
  const graph = useQuery({ queryKey: sharedKeys.graph(token), queryFn: () => getShared(token) })
  // 描くたびに替えない（usePlacePaths の useMemo の鍵）
  const base = useCallback(() => `/s/${token}`, [token])

  const name = graph.data?.place.name
  useEffect(() => {
    if (name !== undefined) document.title = name
  }, [name, pathname])
  useEffect(
    () => () => {
      document.title = APP_TITLE
    },
    [],
  )

  let body: ReactNode
  if (graph.data) body = <Outlet context={graph.data} />
  else if (graph.isError) {
    body =
      codeOf(graph.error) === 'NOT_FOUND' ? (
        <InvalidLink />
      ) : (
        <GraphLoadFailed code={codeOf(graph.error)} onRetry={() => void graph.refetch()} retrying={graph.isFetching} />
      )
  } else body = <p>読み込み中…</p>

  return (
    <SharedFrame>
      <ReadOnlyContext value={true}>
        <PlaceBaseContext value={base}>{body}</PlaceBaseContext>
      </ReadOnlyContext>
    </SharedFrame>
  )
}
