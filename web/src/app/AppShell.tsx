import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, Outlet } from 'react-router'
import DefinitionModals from '../definitions/DefinitionModals'
import AvatarMenu from './AvatarMenu'
import LoadBoundary from './LoadBoundary'
import Logo from './Logo'
import { useModal } from './useModal'

// モーダルの中身は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
const SettingsModal = lazy(() => import('./SettingsModal'))
const PlacesModal = lazy(() => import('../places/PlacesModal'))

// 帯の真ん中（ロゴとアバターの間）の置き場。ページ（図の画面の TopBar）が、
// BarPortal で中身を差し込む。undefined は「枠の外」（部品のテスト）、null は「置き場がまだ描かれていない」
const BarSlot = createContext<HTMLElement | null | undefined>(undefined)

// 帯の真ん中に描く。枠の外（部品だけのテスト）では、その場に描く
export function BarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(BarSlot)
  if (slot === undefined) return children
  if (slot === null) return null
  return createPortal(children, slot)
}

// ?m= のモーダル（設定、場所、定義）。1 度に 1 つだけ描く
function Modals() {
  const { current } = useModal()
  if (current?.kind === 'settings') {
    return (
      <LoadBoundary key="settings" message="設定を表示できませんでした">
        <Suspense fallback={null}>
          <SettingsModal />
        </Suspense>
      </LoadBoundary>
    )
  }
  if (current?.kind === 'places') {
    return (
      <LoadBoundary key="places" message="場所を表示できませんでした">
        <Suspense fallback={null}>
          <PlacesModal />
        </Suspense>
      </LoadBoundary>
    )
  }
  return <DefinitionModals />
}

// ログインしているときの、ただ 1 つの枠（設計書 5.14）。上の帯（左にロゴ、真ん中にページの道具、右の端にアバター）と、ページ。
// 帯の真ん中は、ページが BarPortal で差し込む（図の画面は TopBar。見つからないページなどは、何も差し込まない）。
// DOM の順（＝Tab の順）は、ロゴ → ページの道具 → アバター
export default function AppShell() {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <div className="app-shell">
      <header className="app-bar">
        <Link to="/" className="app-bar-logo" aria-label="Connections（図へ戻る）" title="Connections（図へ戻る）">
          <Logo size="full" alt="" />
          <Logo size="mark" alt="" />
        </Link>
        <div className="app-bar-slot" ref={setSlot} />
        <AvatarMenu />
      </header>
      <BarSlot.Provider value={slot}>
        <main className="app-main">
          <Outlet />
        </main>
      </BarSlot.Provider>
      <Modals />
    </div>
  )
}

