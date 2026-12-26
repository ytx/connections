import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes, useParams } from 'react-router'
import CatalogPage from '../definitions/CatalogPage'
import DefinitionPage from '../definitions/DefinitionPage'
import MyDefinitionsPage from '../definitions/MyDefinitionsPage'
import PlacesPage from '../places/PlacesPage'
import AccountPage from './AccountPage'
import Layout from './Layout'
import LoadBoundary from './LoadBoundary'

// 結線図のページ（React Flow を含む）は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
// 配置図のページ（図に React Flow を使う）も同じ
const DiagramPage = lazy(() => import('../places/DiagramPage'))
const PlanPage = lazy(() => import('../places/plan/PlanPage'))
// 定義の登録・変更のフォームと、取り込みの差分のページも、開いたときに読み込む
const NewDefinitionPage = lazy(() => import('../definitions/DefinitionFormPage').then((m) => ({ default: m.NewDefinitionPage })))
const EditDefinitionPage = lazy(() => import('../definitions/DefinitionFormPage').then((m) => ({ default: m.EditDefinitionPage })))
const MergePage = lazy(() => import('../definitions/MergePage'))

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

// 定義のページ（登録、変更、取り込み）。経路ごとに、受け止めの状態を分ける
function LazyDefinitionPage({ page: Page, name }: { page: typeof MergePage; name: 'new' | 'edit' | 'merge' }) {
  const { id } = useParams()
  return (
    <LoadBoundary key={`definition-${name}:${id}`} message="ページを表示できませんでした">
      <Suspense fallback={<p>読み込み中…</p>}>
        <Page />
      </Suspense>
    </LoadBoundary>
  )
}

function NotFound() {
  return (
    <section>
      <h1>ページが見つかりません</h1>
      <p>
        <Link to="/definitions">定義の一覧へ</Link>
      </p>
    </section>
  )
}

// ログインしているときの経路の一覧。ページを足すときは、Layout の中に Route を足す
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/places" replace />} />
        <Route path="places">
          <Route index element={<PlacesPage />} />
          <Route path=":id" element={<LazyPlacePage page={DiagramPage} name="diagram" />} />
          <Route path=":id/diagrams/:diagramId" element={<LazyPlacePage page={DiagramPage} name="diagram" />} />
          <Route path=":id/plan" element={<LazyPlacePage page={PlanPage} name="plan" />} />
          <Route path=":id/plan/:roomId" element={<LazyPlacePage page={PlanPage} name="plan" />} />
        </Route>
        <Route path="definitions">
          <Route index element={<MyDefinitionsPage />} />
          <Route path="new" element={<LazyDefinitionPage page={NewDefinitionPage} name="new" />} />
          <Route path=":id" element={<DefinitionPage />} />
          <Route path=":id/edit" element={<LazyDefinitionPage page={EditDefinitionPage} name="edit" />} />
          <Route path=":id/merge" element={<LazyDefinitionPage page={MergePage} name="merge" />} />
        </Route>
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
