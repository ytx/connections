import { lazy, Suspense, type ComponentType } from 'react'
import { Link, Route, Routes, useParams } from 'react-router'
import AppShell, { PlainFrame } from './AppShell'
import LoadBoundary from './LoadBoundary'

// 結線図のページ（React Flow を含む）は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
// 配置図のページ（図に React Flow を使う）も同じ
const DiagramPage = lazy(() => import('../places/DiagramPage'))
const PlanPage = lazy(() => import('../places/plan/PlanPage'))
// 定義のページ（一覧、内容、探す、登録・変更のフォーム、取り込みの差分）も、開いたときに読み込む。
// 区切り 9 の Task 7 で、左のパネルとモーダルへ移るまでの、仮のページ
const MyDefinitionsPage = lazy(() => import('../definitions/MyDefinitionsPage'))
const DefinitionPage = lazy(() => import('../definitions/DefinitionPage'))
const CatalogPage = lazy(() => import('../definitions/CatalogPage'))
const NewDefinitionPage = lazy(() => import('../definitions/DefinitionFormPage').then((m) => ({ default: m.NewDefinitionPage })))
const EditDefinitionPage = lazy(() => import('../definitions/DefinitionFormPage').then((m) => ({ default: m.EditDefinitionPage })))
const MergePage = lazy(() => import('../definitions/MergePage'))
// 入口（最後の図へ送る）も、開いたときに読み込む（場所の一覧を待つので、読み込みの間の 1 回が増えても、待ち時間はほぼ同じ）
const Landing = lazy(() => import('./Landing'))

// 入口。道ごとに、受け止めの状態を分ける
function LazyLanding({ modal }: { modal?: 'settings' | 'places' }) {
  return (
    <LoadBoundary key={`landing:${modal ?? ''}`} message="ページを表示できませんでした">
      <Suspense fallback={<p>読み込み中…</p>}>
        <Landing modal={modal} />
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

// 定義のページ。経路ごとに、受け止めの状態を分ける
function LazyDefinitionPage({ page: Page, name }: { page: ComponentType; name: string }) {
  const { id } = useParams()
  return (
    <LoadBoundary key={`definition-${name}:${id}`} message="ページを表示できませんでした">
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

// ログインしているときの経路の一覧。どのページも、1 つの枠（AppShell）の中。
// /、/places、/account は、最後に開いていた図へ送る（Landing。/places は場所のモーダル、/account は設定のモーダルを開いた形）。
// 図の画面でないページ（定義のページ、見つからないページ）は、PlainFrame（帯に仮の入口）の中に置く
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<LazyLanding />} />
        <Route path="places">
          <Route index element={<LazyLanding modal="places" />} />
          <Route path=":id" element={<LazyPlacePage page={DiagramPage} name="diagram" />} />
          <Route path=":id/diagrams/:diagramId" element={<LazyPlacePage page={DiagramPage} name="diagram" />} />
          <Route path=":id/plan" element={<LazyPlacePage page={PlanPage} name="plan" />} />
          <Route path=":id/plan/:roomId" element={<LazyPlacePage page={PlanPage} name="plan" />} />
        </Route>
        <Route path="account" element={<LazyLanding modal="settings" />} />
        <Route element={<PlainFrame />}>
          <Route path="definitions">
            <Route index element={<LazyDefinitionPage page={MyDefinitionsPage} name="list" />} />
            <Route path="new" element={<LazyDefinitionPage page={NewDefinitionPage} name="new" />} />
            <Route path=":id" element={<LazyDefinitionPage page={DefinitionPage} name="detail" />} />
            <Route path=":id/edit" element={<LazyDefinitionPage page={EditDefinitionPage} name="edit" />} />
            <Route path=":id/merge" element={<LazyDefinitionPage page={MergePage} name="merge" />} />
          </Route>
          <Route path="catalog" element={<LazyDefinitionPage page={CatalogPage} name="catalog" />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  )
}
