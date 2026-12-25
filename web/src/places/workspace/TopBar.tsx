import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { messageFor, signOut } from '../../api/session'
import { Release } from '../../app/Layout'
import { codeOf } from '../../app/queryClient'
import { useLeave } from '../../app/useLeave'
import { planPath } from '../plan/paths'

// 帯の「配置図」の選びに出す部屋
export type RoomChoice = { id: number; name: string }

type Props = {
  placeId: number
  placeName: string
  // いま見ている図（結線図か配置図）
  current: 'diagram' | 'plan'
  // 場所の部屋と、配置図で見ている部屋（配置図の入口や、無い部屋のときは null）
  rooms: RoomChoice[]
  roomId: number | null
}

// 図の画面の上の帯（1 行）。左から、場所の一覧へ戻るリンク、場所の名前、「結線図」、「配置図」の選び、右の端に全体のメニュー。
// いま見ているほうに aria-current="page"。帯に項目を足すときは、GlobalMenu の前に置く（右の端は、いつもメニュー）
export default function TopBar({ placeId, placeName, current, rooms, roomId }: Props) {
  return (
    <nav className="topbar" aria-label="場所">
      <Link to="/places" className="topbar-back">
        <span aria-hidden="true">←</span>
        <span className="topbar-back-text">場所の一覧へ</span>
      </Link>
      <h1 className="topbar-name">{placeName}</h1>
      <Link to={`/places/${placeId}`} className="topbar-view" aria-current={current === 'diagram' ? 'page' : undefined}>
        結線図
      </Link>
      <RoomSelect placeId={placeId} rooms={rooms} roomId={roomId} current={current === 'plan'} />
      <GlobalMenu />
    </nav>
  )
}

// 選びの値。どの部屋も選んでいない（結線図のページ、無い部屋）と、部屋が無いときの「（なし）」
const NOT_CHOSEN = ''
const NONE = 'none'
// 閉じた選びで、押している間に、ブラウザが値を替えて change を送るキー（矢印、端、頭の文字で探す）
const MOVING_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'])

// 「配置図」の選び（部屋の名前）。選ぶと、その部屋の配置図へ移る。部屋が無いときは「（なし）」で、選ぶと配置図の入口へ。
// 配置図のページでは、選びに aria-current="page" と、いまの部屋。結線図のページでは「選ぶ」と出す
// （いまの部屋を出すと、同じ部屋を選び直しても change が来ないため）。
// キーボード：閉じた選びで矢印キーなどを押すと、ブラウザは、すぐに値を替えて change を送る。そのたびに移ると、
// 部屋を見比べるだけで画面が替わってしまうので、キーを押している間の change では移らずに選びだけを動かし、Enter で移る。
// 移らずに離れたら、いまの値に戻す。マウスや指で一覧から選んだとき（キーを押していない change）は、すぐに移る
function RoomSelect({ placeId, rooms, roomId, current }: { placeId: number; rooms: RoomChoice[]; roomId: number | null; current: boolean }) {
  const id = useId()
  const navigate = useNavigate()
  const shown = current && rooms.length === 0 ? NONE : current && roomId !== null && rooms.some((r) => r.id === roomId) ? String(roomId) : NOT_CHOSEN
  const [draft, setDraft] = useState<string | null>(null)
  const keying = useRef(false)

  const go = (value: string) => {
    setDraft(null)
    if (value === shown || value === NOT_CHOSEN) return
    void navigate(value === NONE ? planPath(placeId) : planPath(placeId, Number(value)))
  }
  const onKeyDown = (e: KeyboardEvent<HTMLSelectElement>) => {
    if (e.key === 'Enter' && draft !== null) {
      e.preventDefault()
      go(draft)
    } else if (MOVING_KEYS.has(e.key) || (e.key.length === 1 && e.key !== ' ')) {
      keying.current = true
    }
  }
  const onChange = (e: ChangeEvent<HTMLSelectElement>) => {
    if (keying.current) setDraft(e.target.value)
    else go(e.target.value)
  }

  return (
    <span className="topbar-select">
      <label htmlFor={`${id}-room`} className="topbar-select-label">
        配置図
      </label>
      <select
        id={`${id}-room`}
        value={draft ?? shown}
        aria-current={current ? 'page' : undefined}
        onKeyDown={onKeyDown}
        onKeyUp={() => (keying.current = false)}
        onChange={onChange}
        onBlur={() => setDraft(null)}
      >
        {shown === NOT_CHOSEN && (
          <option value={NOT_CHOSEN} hidden>
            {rooms.length === 0 ? '（なし）' : '選ぶ'}
          </option>
        )}
        {rooms.length === 0 ? (
          <option value={NONE}>（なし）</option>
        ) : (
          rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))
        )}
      </select>
    </span>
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
