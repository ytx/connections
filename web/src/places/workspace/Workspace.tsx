import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import BottomBar from './BottomBar'
import { useSheet } from './media'
import SidePanel from './SidePanel'
import Splitter from './Splitter'
import TopBar, { type DiagramChoice, type RoomChoice } from './TopBar'
import type { PanelTab, PanelTabId } from './usePanel'
import { clamp, useStoredSize, useWindowWidth } from './useResize'

// パネルの幅（設計書 5.14「境目のドラッグ」）。240 px から、窓の幅の 6 割まで。最初は 360 px。端末ごとに覚える。
// 覚えた値として受け付けるのは 240〜2400 px（それより大きい値は、壊れた値として扱う）。
// 窓が狭くて収まらないときは、描くときに収める（覚えた値は変えない）
const WIDTH_KEY = 'cx.panel.w'
const WIDTH_MIN = 240
const WIDTH_INITIAL = 360
const WIDTH_STORED_MAX = 2400
const validWidth = (n: number) => n >= WIDTH_MIN && n <= WIDTH_STORED_MAX

// アプリの題名（web/index.html の <title> と同じ。案内の画面、「見つかりません」など、図の外のページの題名）
const APP_TITLE = 'Connections'

// 図のページの題名（タブと履歴に出る）。「場所の名前 – 結線図 | Connections」。離れたら、アプリの題名に戻す。
// 場所の名前は、題名にだけ使う（ログや誤りの応答へは出さない）
function usePageTitle(placeName: string, current: 'diagram' | 'plan') {
  const title = `${placeName} – ${current === 'diagram' ? '結線図' : '配置図'} | ${APP_TITLE}`
  useEffect(() => {
    document.title = title
    return () => {
      document.title = APP_TITLE
    }
  }, [title])
}

type Props = {
  placeId: number
  placeName: string
  current: 'diagram' | 'plan'
  // 場所の部屋（帯の部屋のメニュー。配置図だけ）と、配置図で見ている部屋（無ければ null）
  rooms?: RoomChoice[]
  roomId?: number | null
  // 場所の結線図（帯の結線図のメニュー。結線図だけ）と、見ている図（無ければ null）
  diagrams?: DiagramChoice[]
  diagramId?: number | null
  // 左のパネルのタブ（狭い幅の並びの順。空なら、パネルを出さない）と、選んでいる狭い幅のタブ、開閉（usePanel の値を渡す）
  tabs: PanelTab[]
  tab: PanelTabId
  onTab: (tab: PanelTabId) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  // 図の枠の上の端に重ねて出す知らせ（図を押し下げない。図の大きさは、知らせの有無で変わらない）と、そのまとまりの名前
  // （例「結線図の知らせ」。知らせの文は、すべてこの 1 つのまとまり（role="group"）の中に並べる。
  // ランドマーク（region）にしないのは、知らせが無いときに、空の目印が増えないように）
  notice?: ReactNode
  noticeLabel: string
  // 帯の「…を管理…」と、場所を選ぶボタンを出すか（TopBar の manage、places。既定は、どちらも出す）
  manage?: boolean
  places?: boolean
  // 図
  children: ReactNode
}

// 図の画面（結線図、配置図）の骨組み（設計書 5.12、5.14）。上の帯、左のパネル、残りの全部が図の枠。ページはスクロールしない。
// 帯の道具（場所の名前、切り替え、メニュー、絞り込み）は TopBar が、枠（AppShell）の帯へ差し込む。
// 幅 768 px 未満では、いちばん下に下の帯（BottomBar。切り替えと、パネルのタブ）を置き、パネルは、その上に下から出る。
// 幅が変わっても、図の枠とパネルの中身は作り直さない（下の帯を足し引きするだけ。タブは SidePanel が描く場所を替える）
export default function Workspace(props: Props) {
  const { placeId, placeName, current, rooms, roomId = null, diagrams, diagramId = null, tabs, tab, onTab, open, onOpenChange, notice, noticeLabel, manage, places, children } = props
  usePageTitle(placeName, current)
  const sheet = useSheet()
  // 下の帯の、タブの置き場（描かれたら入る）
  const [tabSlot, setTabSlot] = useState<HTMLElement | null>(null)
  // タブが 1 つも無い（図が出せない FrameOnly）ときは、左のパネルを出さない（図の枠が、幅いっぱい）
  const hasPanel = tabs.length > 0
  const [storedWidth, setWidth, resetWidth] = useStoredSize(WIDTH_KEY, WIDTH_INITIAL, validWidth)
  const widthMax = Math.max(WIDTH_MIN, Math.floor(useWindowWidth() * 0.6))
  const width = clamp(storedWidth, WIDTH_MIN, widthMax)
  // パネルの幅の境目（パネルの右の端。SidePanel が、広い幅で開いているときだけ、パネルの最後に描く）
  const widthHandle = (
    <Splitter
      orientation="vertical"
      label="パネルの幅"
      value={width}
      min={WIDTH_MIN}
      max={widthMax}
      step={16}
      onChange={(n) => setWidth(Math.round(n))}
      onReset={resetWidth}
    />
  )
  return (
    <div className="workspace">
      <TopBar placeId={placeId} placeName={placeName} current={current} rooms={rooms} roomId={roomId} diagrams={diagrams} diagramId={diagramId} manage={manage} places={places} />
      {/* 下の帯は、見た目はいちばん下（CSS の order）。DOM（＝Tab の順）は、パネルと図より前に置く
          （タブから Tab で、そのタブの中身へ進めるように） */}
      {sheet && <BottomBar placeId={placeId} current={current} tabsRef={hasPanel ? setTabSlot : undefined} />}
      <div className={open && hasPanel ? 'workspace-body' : 'workspace-body workspace-panel-closed'} style={{ '--panel-w': `${width}px` } as CSSProperties}>
        {hasPanel && (
          <SidePanel tabs={tabs} tab={tab} onTab={onTab} open={open} onOpenChange={onOpenChange} tabSlot={tabSlot} widthHandle={widthHandle} />
        )}
        <div className="workspace-frame">
          {/* 図より前に置く（Tab の順で、知らせを閉じるボタンが図の前に来る）。見た目は、図の上の端に重ねる */}
          <div className="workspace-notice" role="group" aria-label={noticeLabel}>
            {notice}
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}
