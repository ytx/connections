import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, Outlet, useLocation } from 'react-router'
import DefinitionModals from '../definitions/DefinitionModals'
import { placeViewOf } from '../places/placeView'
import LoadBoundary from './LoadBoundary'
import Logo from './Logo'
import MainMenu from './MainMenu'
import { useMe } from './useMe'
import { useModal } from './useModal'

// モーダルの中身は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
const SettingsModal = lazy(() => import('./SettingsModal'))
const PlacesModal = lazy(() => import('../places/PlacesModal'))
const ManageModal = lazy(() => import('../places/ManageModal'))
const ReviewModal = lazy(() => import('../review/ReviewModal'))
const DefinitionsModal = lazy(() => import('../definitions/DefinitionsModal'))

// 帯の真ん中（ロゴとメニューの間）の置き場。ページ（図の画面の TopBar）が、
// BarPortal で中身を差し込む。undefined は「枠の外」（部品のテスト）、null は「置き場がまだ描かれていない」。
// 公開リンクの画面の枠（shared/SharedShell）も、同じ置き場を使う（入口のファイルを増やさないよう、ここから export する）
// oxlint-disable-next-line react/only-export-components
export const BarSlot = createContext<HTMLElement | null | undefined>(undefined)

// 帯の真ん中に描く。枠の外（部品だけのテスト）では、その場に描く
export function BarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(BarSlot)
  if (slot === undefined) return children
  if (slot === null) return null
  return createPortal(children, slot)
}

// 管理者でない人が、管理（?m=review）を URL で開いたとき：何も出さずに閉じる（中身も読み込まない）
function CloseNow() {
  const { close } = useModal()
  useEffect(() => close(), [close])
  return null
}

// ?m= のモーダル（設定、場所、結線図・部屋の管理、管理、メニューの「定義」、定義）。1 度に 1 つだけ描く。
// 管理は、図のページ（/places/{id}…）にいるときだけ（いま見ているほうの図・部屋を扱う）
function Modals() {
  const { current } = useModal()
  const isAdmin = useMe().data?.user?.is_admin === true
  const { pathname } = useLocation()
  if (current?.kind === 'manage') {
    const target = placeViewOf(pathname)
    if (target === null) return null
    return (
      <LoadBoundary key="manage" message="管理の画面を表示できませんでした">
        <Suspense fallback={null}>
          <ManageModal key={`${target.placeId}-${target.view}`} placeId={target.placeId} view={target.view} currentId={target.id} />
        </Suspense>
      </LoadBoundary>
    )
  }
  if (current?.kind === 'review') {
    if (!isAdmin) return <CloseNow />
    return (
      <LoadBoundary key="review" message="管理の画面を表示できませんでした">
        <Suspense fallback={null}>
          <ReviewModal />
        </Suspense>
      </LoadBoundary>
    )
  }
  if (current?.kind === 'settings') {
    return (
      <LoadBoundary key="settings" message="設定を表示できませんでした">
        <Suspense fallback={null}>
          <SettingsModal />
        </Suspense>
      </LoadBoundary>
    )
  }
  if (current?.kind === 'defs') {
    return (
      <LoadBoundary key="defs" message="定義を表示できませんでした">
        <Suspense fallback={null}>
          <DefinitionsModal />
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

// ログインしているときの、ただ 1 つの枠（設計書 5.14）。上の帯（左にロゴ、真ん中にページの道具、右の端にメニュー（☰））と、ページ。
// 帯の真ん中は、ページが BarPortal で差し込む（図の画面は TopBar。見つからないページなどは、何も差し込まない）。
// DOM の順（＝Tab の順）は、ロゴ → ページの道具 → メニュー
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
        <MainMenu />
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

