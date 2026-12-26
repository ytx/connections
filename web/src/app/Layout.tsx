import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { fetchHealth } from '../api/health'
import LoadBoundary from './LoadBoundary'
import { useModal } from './useModal'

// 設定のモーダルは、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
const SettingsModal = lazy(() => import('./SettingsModal'))

// ?m= のモーダル（いまは設定だけ。開く入口と、ほかのモーダルは、枠を作り直すときに足す）
function Modals() {
  const { current } = useModal()
  if (current?.kind !== 'settings') return null
  return (
    <LoadBoundary key="settings" message="設定を表示できませんでした">
      <Suspense fallback={null}>
        <SettingsModal />
      </Suspense>
    </LoadBoundary>
  )
}

// 下に出す、いま動いている版
export function Release() {
  const health = useQuery({ queryKey: ['health'], queryFn: () => fetchHealth(), staleTime: Infinity })
  return <footer>release: {health.data ? health.data.release : '…'}</footer>
}

// ログインしているときの枠。上にアプリの名前とリンク、真ん中にページ、下に版
export default function Layout() {
  return (
    <div className="layout">
      <header className="app-header">
        <Link to="/places" className="app-name">
          connections
        </Link>
        <nav aria-label="メニュー">
          <NavLink to="/places">場所</NavLink>
          <NavLink to="/definitions">定義</NavLink>
          <NavLink to="/catalog">探す</NavLink>
          <NavLink to="/account">アカウント</NavLink>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
      <Release />
      <Modals />
    </div>
  )
}
