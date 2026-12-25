import { Link, NavLink } from 'react-router'
import { messageFor, signOut } from '../../api/session'
import { Release } from '../../app/Layout'
import { codeOf } from '../../app/queryClient'
import { useLeave } from '../../app/useLeave'
import { planPath } from '../plan/paths'
import MenuButton from './MenuButton'
import PickMenu from './PickMenu'

// 帯の部屋のメニューに出す部屋
export type RoomChoice = { id: number; name: string }

type Props = {
  placeId: number
  placeName: string
  // いま見ている図（結線図か配置図）
  current: 'diagram' | 'plan'
  // 場所の部屋と、配置図で見ている部屋（配置図の入口や、無い部屋のときは null）。配置図のページでだけ使う
  rooms?: RoomChoice[]
  roomId?: number | null
}

// 図の画面の上の帯（1 行）。左から、場所の一覧へ戻るリンク、場所の名前、「結線図」「配置図」の切り替え（いま見ているほうに
// aria-current="page"）、いま見ているほうの中身を選ぶメニュー（配置図では部屋。部屋が無ければ出さない）、右の端に全体のメニュー。
// 帯に項目を足すときは、GlobalMenu の前に置く（右の端は、いつもメニュー）
export default function TopBar({ placeId, placeName, current, rooms = [], roomId = null }: Props) {
  const room = rooms.find((r) => r.id === roomId)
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
      <Link to={planPath(placeId)} className="topbar-view" aria-current={current === 'plan' ? 'page' : undefined}>
        配置図
      </Link>
      {current === 'plan' && rooms.length > 0 && (
        <PickMenu
          label="部屋を選ぶ"
          current={room?.name ?? '部屋を選ぶ'}
          items={rooms.map((r) => ({ key: r.id, text: r.name, to: planPath(placeId, r.id), current: r.id === roomId }))}
        />
      )}
      <GlobalMenu />
    </nav>
  )
}

// アプリ全体の見出し（アプリの名前、場所・定義・探す・アカウント、ログアウト）を、1 つのメニューにまとめたもの。
// 開閉のボタン（aria-expanded）と、その直後の欄（Tab で入れる）。Esc、外を押す、外へフォーカスが移る、リンクで移る、で閉じる
function GlobalMenu() {
  const leave = useLeave()
  const failed = leave.error && codeOf(leave.error) !== 'UNAUTHENTICATED'
  return (
    <MenuButton
      className="global-menu"
      popupClassName="global-menu-popup"
      button={
        <>
          <span aria-hidden="true">☰</span>
          <span className="global-menu-text">メニュー</span>
        </>
      }
    >
      {(close) => (
        <>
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
        </>
      )}
    </MenuButton>
  )
}
