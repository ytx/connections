import { lazy, Suspense } from 'react'
import { Link, Route, Routes, useParams, useSearchParams } from 'react-router'
import AppShell from './AppShell'
import LoadBoundary from './LoadBoundary'
import { parseModalId, type ModalState } from './useModal'

// 結線図のページ（React Flow を含む）は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
// 配置図のページ（図に React Flow を使う）も同じ
const DiagramPage = lazy(() => import('../places/DiagramPage'))
const PlanPage = lazy(() => import('../places/plan/PlanPage'))
// 入口（最後の図へ送る）も、開いたときに読み込む（場所の一覧を待つので、読み込みの間の 1 回が増えても、待ち時間はほぼ同じ）
const Landing = lazy(() => import('./Landing'))

type LandingProps = { modal?: ModalState; other?: number }

// 入口。道ごとに、受け止めの状態を分ける
function LazyLanding({ modal, other }: LandingProps) {
  return (
    <LoadBoundary key={`landing:${modal?.kind ?? ''}`} message="ページを表示できませんでした">
      <Suspense fallback={<p>読み込み中…</p>}>
        <Landing modal={modal} other={other} />
      </Suspense>
    </LoadBoundary>
  )
}

// 場所の id と、結線図か配置図かごとに、受け止めの状態を分ける
// （場所 1 で誤りになった後に、場所 2 へ、または配置図へ移ると、誤りの表示が消える。部屋や結線図を替えても分けない）
function LazyPlacePage({ page: Page, name }: { page: typeof DiagramPage; name: 'diagram' | 'plan' }) {
  const { id } = useParams()
  return (
    <LoadBoundary key={`${name}:${id}`} message="図を表示できませんでした">
      <Suspense fallback={<p>読み込み中…</p>}>
        <Page />
      </Suspense>
    </LoadBoundary>
  )
}

// 知らない道（設計書 5.14：最後の図へ送らず、枠の中に出す）
function NotFound() {
  return (
    <section>
      <h1>ページが見つかりません</h1>
      <p>
        <Link to="/">図へ戻る</Link>
      </p>
    </section>
  )
}

// 定義のページの古い URL（/definitions/{id}、/edit、/merge?other=）。最後に開いていた図へ送り、定義のモーダルを開いた形にする。
// id が正の整数でなければ「ページが見つかりません」
function LegacyDefinition({ kind }: { kind: 'def' | 'def-edit' | 'def-merge' }) {
  const id = parseModalId(useParams().id)
  const other = parseModalId(useSearchParams()[0].get('other'))
  if (id === null) return <NotFound />
  return <LazyLanding modal={{ kind, id }} other={kind === 'def-merge' ? (other ?? undefined) : undefined} />
}

// ログインしているときの経路の一覧。どのページも、1 つの枠（AppShell）の中。
// /、/places、/account、/definitions…、/catalog は、最後に開いていた図へ送る（Landing。設計書 5.14 の古い URL）：
// /places は場所のモーダル、/account は設定のモーダル、/definitions/… は定義のモーダルを開いた形。
// /definitions と /catalog は、「定義」のモーダル（?m=defs。メニューの「定義」）を開いた形
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<LazyLanding />} />
        <Route path="places">
          <Route index element={<LazyLanding modal={{ kind: 'places' }} />} />
          <Route path=":id" element={<LazyPlacePage page={DiagramPage} name="diagram" />} />
          <Route path=":id/diagrams/:diagramId" element={<LazyPlacePage page={DiagramPage} name="diagram" />} />
          <Route path=":id/plan" element={<LazyPlacePage page={PlanPage} name="plan" />} />
          <Route path=":id/plan/:roomId" element={<LazyPlacePage page={PlanPage} name="plan" />} />
        </Route>
        <Route path="account" element={<LazyLanding modal={{ kind: 'settings' }} />} />
        <Route path="definitions">
          <Route index element={<LazyLanding modal={{ kind: 'defs' }} />} />
          <Route path="new" element={<LazyLanding modal={{ kind: 'def-new' }} />} />
          <Route path=":id" element={<LegacyDefinition kind="def" />} />
          <Route path=":id/edit" element={<LegacyDefinition kind="def-edit" />} />
          <Route path=":id/merge" element={<LegacyDefinition kind="def-merge" />} />
        </Route>
        <Route path="catalog" element={<LazyLanding modal={{ kind: 'defs' }} />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
