import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes, useParams } from 'react-router'
import CatalogPage from '../definitions/CatalogPage'
import DefinitionPage from '../definitions/DefinitionPage'
import { EditDefinitionPage, NewDefinitionPage } from '../definitions/DefinitionFormPage'
import MergePage from '../definitions/MergePage'
import MyDefinitionsPage from '../definitions/MyDefinitionsPage'
import PlacesPage from '../places/PlacesPage'
import AccountPage from './AccountPage'
import Layout from './Layout'
import LoadBoundary from './LoadBoundary'

// 結線図のページ（React Flow を含む）は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
// 配置図のページ（図に React Flow を使う）も同じ
const DiagramPage = lazy(() => import('../places/DiagramPage'))
const PlanPage = lazy(() => import('../places/plan/PlanPage'))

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
          <Route path="new" element={<NewDefinitionPage />} />
          <Route path=":id" element={<DefinitionPage />} />
          <Route path=":id/edit" element={<EditDefinitionPage />} />
          <Route path=":id/merge" element={<MergePage />} />
        </Route>
        <Route path="catalog" element={<CatalogPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
