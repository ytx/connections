import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, Outlet, useLocation } from 'react-router'
import IconButton from '../ui/IconButton'
import { IconDevice, IconSearch } from '../ui/icons'
import AvatarMenu from './AvatarMenu'
import { readLast } from './lastOpened'
import LoadBoundary from './LoadBoundary'
import Logo from './Logo'
import { useModal } from './useModal'
import { diagramPath } from '../places/diagram/paths'
import { planPath } from '../places/plan/paths'

// モーダルの中身は、開いたときに読み込む（最初に読み込む JavaScript を小さくする）
const SettingsModal = lazy(() => import('./SettingsModal'))
const PlacesModal = lazy(() => import('../places/PlacesModal'))

// 帯の真ん中（ロゴとアバターの間）の置き場。ページ（図の画面の TopBar、定義のページの PlainFrame）が、
// BarPortal で中身を差し込む。undefined は「枠の外」（部品のテスト）、null は「置き場がまだ描かれていない」
const BarSlot = createContext<HTMLElement | null | undefined>(undefined)

// 帯の真ん中に描く。枠の外（部品だけのテスト）では、その場に描く
export function BarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(BarSlot)
  if (slot === undefined) return children
  if (slot === null) return null
  return createPortal(children, slot)
}

// 定義のページへの、仮の入口（区切り 9 の Task 7 で、左のパネルの「足す」へ移り、無くなる）。
// 幅 768 px 未満では、文字を隠してアイコンだけにする（文字は読み上げの名前に残る）
export function TempLinks() {
  const { pathname } = useLocation()
  const at = (prefix: string) => (pathname === prefix || pathname.startsWith(`${prefix}/`) ? 'page' : undefined)
  return (
    <span className="app-bar-temp">
      <IconButton as="link" to="/definitions" icon={IconDevice} label="定義" showLabel current={at('/definitions')} />
      <IconButton as="link" to="/catalog" icon={IconSearch} label="探す" showLabel current={at('/catalog')} />
    </span>
  )
}

// 図の画面でないページ（定義のページ、見つからないページ）の帯。「結線図」「配置図」は、最後に開いていた場所へ（覚えていなければ /）
function PlainBar() {
  const last = readLast()
  return (
    <nav className="app-bar-nav" aria-label="場所">
      <TempLinks />
      <span className="app-bar-tools">
        <Link to={last ? diagramPath(last.place) : '/'} className="app-bar-view">
          結線図
        </Link>
        <Link to={last ? planPath(last.place) : '/'} className="app-bar-view">
          配置図
        </Link>
      </span>
    </nav>
  )
}

// 図の画面でないページの枠（帯に PlainBar を差し込み、ページを描く）
export function PlainFrame() {
  return (
    <>
      <BarPortal>
        <PlainBar />
      </BarPortal>
      <Outlet />
    </>
  )
}

// ?m= のモーダル（設定、場所。定義は Task 7 で足す）。1 度に 1 つだけ描く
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
  return null
}

// ログインしているときの、ただ 1 つの枠（設計書 5.14）。上の帯（左にロゴ、真ん中にページの道具、右の端にアバター）と、ページ。
// 帯の真ん中は、ページが BarPortal で差し込む（図の画面は TopBar、定義のページは PlainFrame）。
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

