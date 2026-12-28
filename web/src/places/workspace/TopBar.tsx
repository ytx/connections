import { Link, useLocation } from 'react-router'
import { BarPortal } from '../../app/AppShell'
import { useModal } from '../../app/useModal'
import { FAMILIES, familyLabel, useOnly, withOnly, type Family } from '../families'
import { usePlacePaths } from '../placePaths'
import { IconDiagram, IconFilter, IconPlan } from '../../ui/icons'
import { useSheet } from './media'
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
  // 図・部屋のメニューの最後の「結線図を管理…」「部屋を管理…」を出すか（既定は出す）
  manage?: boolean
  // 場所の名前を、場所を選ぶボタン（場所のモーダル）にするか（既定はする）。出さないときは、見出しの文だけ。
  // 読み取り専用の画面が決める（公開リンクの画面では出さない。通信がないときは、場所を選べるので出す）
  places?: boolean
}

// 図の画面の、帯の道具（設計書 5.14）。枠（AppShell）の帯の真ん中に差し込む（BarPortal）。
// 左から、場所の名前（見出し。押すと場所のモーダル）、右へ寄せて、「結線図」「配置図」の切り替え
// （いま見ているほうに aria-current="page"。それぞれの入口へ。入口は、最初の図・部屋へ移る）、いま見ているほうの中身を選ぶメニュー
// （結線図では図、配置図では部屋。最後に「結線図を管理…」「部屋を管理…」。1 つも無くても出す）、種類で絞るメニュー。帯の右の端（メニュー）は枠が描く。
// 場所の中のリンクは、いまの絞り方（?only=）を引き継ぐ（usePlacePaths）。幅の狭い画面では、場所の名前を短く切る
// 幅 768 px 未満（設計書 5.14）では、帯を上と下に分ける：上の帯には、場所の名前と絞り込みだけ。図・部屋のメニューは、その下の 1 行
// （.app-bar-subrow。見た目は帯の下に、幅いっぱい）。「結線図」「配置図」の切り替えは、下の帯（BottomBar）へ移るので、ここには出さない
export default function TopBar({ placeId, placeName, current, rooms = [], roomId = null, diagrams = [], diagramId = null, manage = true, places = true }: Props) {
  const room = rooms.find((r) => r.id === roomId)
  const diagram = diagrams.find((d) => d.id === diagramId)
  const paths = usePlacePaths()
  const { open } = useModal()
  const sheet = useSheet()
  // 図・部屋のメニュー。1 つも無いときも出す（項目は、最後の「…を管理…」だけ）。管理は、モーダル（?m=manage）。
  // 管理を出さない（manage が偽）ときは、項目が 1 つも無ければ、メニューを出さない
  const pickItems =
    current === 'diagram'
      ? diagrams.map((d) => ({ key: d.id, text: d.name, to: paths.diagram(placeId, d.id), current: d.id === diagramId }))
      : rooms.map((r) => ({ key: r.id, text: r.name, to: paths.plan(placeId, r.id), current: r.id === roomId }))
  const footer = manage ? { text: current === 'diagram' ? '結線図を管理…' : '部屋を管理…', onSelect: () => open({ kind: 'manage' }) } : undefined
  const pick =
    !manage && pickItems.length === 0 ? null : current === 'diagram' ? (
      <PickMenu label="結線図を選ぶ" current={diagram?.name ?? '結線図を選ぶ'} items={pickItems} footer={footer} />
    ) : (
      <PickMenu label="部屋を選ぶ" current={room?.name ?? '部屋を選ぶ'} items={pickItems} footer={footer} />
    )
  return (
    <BarPortal>
      <nav className="app-bar-nav app-bar-nav-place" aria-label="場所">
        <h1 className="app-bar-place">
          {places ? (
            <button type="button" aria-haspopup="dialog" title="場所を選ぶ・作る" onClick={() => open({ kind: 'places' })}>
              <span className="app-bar-place-name">{placeName}</span>
              <span aria-hidden="true">▾</span>
            </button>
          ) : (
            <span className="app-bar-place-name">{placeName}</span>
          )}
        </h1>
        <span className="app-bar-tools">
          {!sheet && (
            <>
              <Link to={paths.diagram(placeId)} className="app-bar-view" aria-current={current === 'diagram' ? 'page' : undefined}>
                <IconDiagram aria-hidden="true" focusable="false" />
                結線図
              </Link>
              <Link to={paths.plan(placeId)} className="app-bar-view" aria-current={current === 'plan' ? 'page' : undefined}>
                <IconPlan aria-hidden="true" focusable="false" />
                配置図
              </Link>
              {pick}
            </>
          )}
          <FilterMenu />
        </span>
        {sheet && pick && <div className="app-bar-subrow">{pick}</div>}
      </nav>
    </BarPortal>
  )
}

// 幅の狭い画面で、帯のボタンに出す短い名前（帯を 1 行に収めるため。一覧の項目は、元の名前のまま）
const SHORT_LABELS: Partial<Record<Family, string>> = { network: 'ネット', other: 'ほか' }

// 種類で絞る（設計書 5.6）。ボタンは、じょうごのアイコン。絞っているときは、仲間の名前と印（PickMenu の active）を足し、
// ボタンの名前に「絞り込み中」。絞っていないときは、アイコンだけ（名前と title は「種類で絞る：すべて」）。項目は、いまのページに ?only= を付けたリンク（「すべて」は外したもの）。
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
      prefix={<IconFilter aria-hidden="true" focusable="false" />}
      title={only === null ? '種類で絞る' : undefined}
      className="filter-menu"
      current={only === null ? 'すべて' : <FamilyName family={only} />}
      currentText={only === null ? 'すべて' : `${familyLabel(only)}（絞り込み中）`}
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
