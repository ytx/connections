import { Link, Navigate, Route, Routes } from 'react-router'
import AccountPage from './AccountPage'
import Layout from './Layout'

// 中身は Task 6 と Task 7 で作る。いまは見出しだけ
function Placeholder({ title }: { title: string }) {
  return <h1>{title}</h1>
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
        <Route index element={<Navigate to="/definitions" replace />} />
        <Route path="definitions">
          <Route index element={<Placeholder title="定義" />} />
          <Route path="new" element={<Placeholder title="定義を登録" />} />
          <Route path=":id" element={<Placeholder title="定義" />} />
          <Route path=":id/edit" element={<Placeholder title="定義を変更" />} />
          <Route path=":id/merge" element={<Placeholder title="取り込む" />} />
        </Route>
        <Route path="catalog" element={<Placeholder title="探す" />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
