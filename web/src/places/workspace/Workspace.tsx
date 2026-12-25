import type { ReactNode } from 'react'
import SidePanel from './SidePanel'
import TopBar from './TopBar'
import type { PanelTab, PanelTabId } from './usePanel'

type Props = {
  placeId: number
  placeName: string
  current: 'diagram' | 'plan'
  // 左のパネルのタブ（並びの順）と、選んでいるタブ、開閉（usePanel の値を渡す）
  tabs: PanelTab[]
  tab: PanelTabId
  onTab: (tab: PanelTabId) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  // 図の枠の上の端に重ねて出す知らせ（図を押し下げない。図の大きさは、知らせの有無で変わらない）
  notice?: ReactNode
  // 図
  children: ReactNode
}

// 図の画面（結線図、配置図）の骨組み（設計書 5.12）。上の帯、左のパネル、残りの全部が図の枠。ページはスクロールしない。
// この骨組みがあるときは、アプリ全体の見出しを出さない（index.css の .layout:has(.workspace)。見出しは帯のメニューにある）
export default function Workspace({ placeId, placeName, current, tabs, tab, onTab, open, onOpenChange, notice, children }: Props) {
  return (
    <div className="workspace">
      <TopBar placeId={placeId} placeName={placeName} current={current} />
      <div className={open ? 'workspace-body' : 'workspace-body workspace-panel-closed'}>
        <SidePanel tabs={tabs} tab={tab} onTab={onTab} open={open} onOpenChange={onOpenChange} />
        <div className="workspace-frame">
          {/* 図より前に置く（Tab の順で、知らせを閉じるボタンが図の前に来る）。見た目は、図の上の端に重ねる */}
          <div className="workspace-notice">{notice}</div>
          {children}
        </div>
      </div>
    </div>
  )
}
