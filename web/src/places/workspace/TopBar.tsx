import { Link, NavLink, useLocation } from 'react-router'
import { messageFor, signOut } from '../../api/session'
import { Release } from '../../app/Layout'
import { codeOf } from '../../app/queryClient'
import { useLeave } from '../../app/useLeave'
import { FAMILIES, familyLabel, useOnly, withOnly, type Family } from '../families'
import { usePlacePaths } from '../placePaths'
import MenuButton from './MenuButton'
import PickMenu from './PickMenu'

// 帯のメニューに出す部屋と結線図
export type RoomChoice = { id: number; name: string }
export type DiagramChoice = { id: number; name: string }

type Props = {
  placeId: number
  placeName: string
  // いま見ている図（結線図か配置図）
  current: 'diagram' | 'plan'
  // 場所の部屋と、配置図で見ている部屋（配置図の入口や、無い部屋のときは null）。配置図のページでだけ使う
  rooms?: RoomChoice[]
  roomId?: number | null
  // 場所の結線図と、見ている図（入口や、無い図のときは null）。結線図のページでだけ使う
  diagrams?: DiagramChoice[]
  diagramId?: number | null
}

// 図の画面の上の帯（1 行）。左から、場所の一覧へ戻るリンク、場所の名前、「結線図」「配置図」の切り替え（いま見ているほうに
// aria-current="page"。それぞれの入口へ。入口は、最初の図・部屋へ移る）、いま見ているほうの中身を選ぶメニュー
// （結線図では図、配置図では部屋。1 つも無ければ出さない。1 つでも出す）、種類で絞るメニュー、右の端に全体のメニュー。
// 場所の中のリンクは、いまの絞り方（?only=）を引き継ぐ（usePlacePaths）。幅の狭い画面では、場所の名前を帯に見せず
// （見出しは読み上げには残す）、全体のメニューの一番上に出す。
// 帯に項目を足すときは、GlobalMenu の前に置く（右の端は、いつもメニュー）
export default function TopBar({ placeId, placeName, current, rooms = [], roomId = null, diagrams = [], diagramId = null }: Props) {
  const room = rooms.find((r) => r.id === roomId)
  const diagram = diagrams.find((d) => d.id === diagramId)
  const paths = usePlacePaths()
  return (
    <nav className="topbar" aria-label="場所">
      <Link to="/places" className="topbar-back">
        <span aria-hidden="true">←</span>
        <span className="topbar-back-text">場所の一覧へ</span>
      </Link>
      <h1 className="topbar-name">{placeName}</h1>
      <Link to={paths.diagram(placeId)} className="topbar-view" aria-current={current === 'diagram' ? 'page' : undefined}>
        結線図
      </Link>
      <Link to={paths.plan(placeId)} className="topbar-view" aria-current={current === 'plan' ? 'page' : undefined}>
        配置図
      </Link>
      {current === 'diagram' && diagrams.length > 0 && (
        <PickMenu
          label="結線図を選ぶ"
          current={diagram?.name ?? '結線図を選ぶ'}
          items={diagrams.map((d) => ({ key: d.id, text: d.name, to: paths.diagram(placeId, d.id), current: d.id === diagramId }))}
        />
      )}
      {current === 'plan' && rooms.length > 0 && (
        <PickMenu
          label="部屋を選ぶ"
          current={room?.name ?? '部屋を選ぶ'}
          items={rooms.map((r) => ({ key: r.id, text: r.name, to: paths.plan(placeId, r.id), current: r.id === roomId }))}
        />
      )}
      <FilterMenu />
      <GlobalMenu placeName={placeName} />
    </nav>
  )
}

// 幅の狭い画面で、帯のボタンに出す短い名前（帯を 1 行に収めるため。一覧の項目は、元の名前のまま）
const SHORT_LABELS: Partial<Record<Family, string>> = { network: 'ネット', other: 'ほか' }

// 種類で絞る（設計書 5.6）。項目は、いまのページに ?only= を付けたリンク（「すべて」は外したもの）。
// 同じページの見え方を変えるだけなので、移っても履歴を足さない（replace）。いまの項目は aria-current="true"
function FilterMenu() {
  const only = useOnly()
  const { pathname } = useLocation()
  const items = [
    { key: 'all', text: 'すべて', to: pathname, current: only === null },
    ...FAMILIES.map((f) => ({ key: f.id, text: f.label, to: withOnly(pathname, f.id), current: only === f.id })),
  ]
  return (
    <PickMenu
      label="種類で絞る"
      prefix="絞る"
      className="filter-menu"
      current={only === null ? 'すべて' : <FamilyName family={only} />}
      currentText={only === null ? 'すべて' : familyLabel(only)}
      items={items}
      currentKind="true"
      replace
      active={only !== null}
    />
  )
}

// 絞っている仲間の名前。短い名前があれば、幅の狭い画面では、そちらを見せる（CSS）
function FamilyName({ family }: { family: Family }) {
  const short = SHORT_LABELS[family]
  if (!short) return familyLabel(family)
  return (
    <>
      <span className="family-long">{familyLabel(family)}</span>
      <span className="family-short">{short}</span>
    </>
  )
}

// アプリ全体の見出し（アプリの名前、場所・定義・探す・アカウント、ログアウト）を、1 つのメニューにまとめたもの。
// 開閉のボタン（aria-expanded）と、その直後の欄（Tab で入れる）。Esc、外を押す、外へフォーカスが移る、リンクで移る、で閉じる
function GlobalMenu({ placeName }: { placeName: string }) {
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
          <p className="global-menu-place">{placeName}</p>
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
