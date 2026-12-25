import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { Link, NavLink } from 'react-router'
import { messageFor, signOut } from '../../api/session'
import { Release } from '../../app/Layout'
import { codeOf } from '../../app/queryClient'
import { useLeave } from '../../app/useLeave'
import PlaceTabs from '../PlaceTabs'

type Props = {
  placeId: number
  placeName: string
  // いま見ている図（結線図か配置図）
  current: 'diagram' | 'plan'
}

// 図の画面の上の帯（1 行）。左から、場所の一覧へ戻るリンク、場所の名前、結線図と配置図の切り替え、右の端に全体のメニュー。
// 帯に項目を足すときは、PlaceTabs と GlobalMenu のあいだに置く（右の端は、いつもメニュー）
export default function TopBar({ placeId, placeName, current }: Props) {
  return (
    <nav className="topbar" aria-label="場所">
      <Link to="/places" className="topbar-back">
        <span aria-hidden="true">←</span>
        <span className="topbar-back-text">場所の一覧へ</span>
      </Link>
      <h1 className="topbar-name">{placeName}</h1>
      <PlaceTabs placeId={placeId} current={current} />
      <GlobalMenu />
    </nav>
  )
}

// アプリ全体の見出し（アプリの名前、場所・定義・探す・アカウント、ログアウト）を、1 つのメニューにまとめたもの。
// 開閉のボタン（aria-expanded）と、その直後の欄（Tab で入れる）。Esc、外を押す、外へフォーカスが移る、リンクで移る、で閉じる
function GlobalMenu() {
  const id = useId()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const leave = useLeave()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return
    e.stopPropagation()
    setOpen(false)
    button.current?.focus()
  }
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
  }
  const close = () => setOpen(false)
  const failed = leave.error && codeOf(leave.error) !== 'UNAUTHENTICATED'

  return (
    <div className="global-menu" ref={root} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button ref={button} type="button" aria-expanded={open} aria-controls={`${id}-menu`} onClick={() => setOpen((v) => !v)}>
        <span aria-hidden="true">☰</span>
        <span className="global-menu-text">メニュー</span>
      </button>
      {open && (
        <div id={`${id}-menu`} className="global-menu-popup">
          <Link to="/places" className="app-name" onClick={close}>
            connections
          </Link>
          <nav aria-label="メニュー">
            <NavLink to="/places" onClick={close}>
              場所
            </NavLink>
            <NavLink to="/definitions" onClick={close}>
              定義
            </NavLink>
            <NavLink to="/catalog" onClick={close}>
              探す
            </NavLink>
            <NavLink to="/account" onClick={close}>
              アカウント
            </NavLink>
          </nav>
          {failed && (
            <p role="alert" className="error">
              {messageFor(codeOf(leave.error))}
            </p>
          )}
          <button type="button" onClick={() => leave.mutate(signOut)} disabled={leave.isPending}>
            ログアウト
          </button>
          <Release />
        </div>
      )}
    </div>
  )
}
