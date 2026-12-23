import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router'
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
const DiagramPage = lazy(() => import('../places/DiagramPage'))

function LazyDiagramPage() {
  return (
    <LoadBoundary message="図を読み込めませんでした">
      <Suspense fallback={<p>読み込み中…</p>}>
        <DiagramPage />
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
          <Route path=":id" element={<LazyDiagramPage />} />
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
