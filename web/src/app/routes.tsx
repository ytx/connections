import { Link, Navigate, Route, Routes } from 'react-router'
import CatalogPage from '../definitions/CatalogPage'
import DefinitionPage from '../definitions/DefinitionPage'
import { EditDefinitionPage, NewDefinitionPage } from '../definitions/DefinitionFormPage'
import MergePage from '../definitions/MergePage'
import MyDefinitionsPage from '../definitions/MyDefinitionsPage'
import DiagramPage from '../places/DiagramPage'
import PlacesPage from '../places/PlacesPage'
import AccountPage from './AccountPage'
import Layout from './Layout'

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
          <Route path=":id" element={<DiagramPage />} />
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
