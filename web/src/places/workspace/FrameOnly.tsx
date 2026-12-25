import { useEffect, type ReactNode } from 'react'
import type { Graph } from '../types'
import type { Panel, PanelTab } from './usePanel'
import Workspace from './Workspace'

type Props = {
  graph: Graph
  current: 'diagram' | 'plan'
  panel: Panel
  // 「管理」のタブの中身（結線図・部屋を作るフォーム）
  manage: ReactNode
  // 図の枠の上の端の知らせ（移ってきた理由）と、その名前
  notice: ReactNode
  noticeLabel: string
  // 図の枠に出す文（「結線図がありません」「部屋が見つかりません」など）
  children: ReactNode
}

// 図が出せないとき（結線図・部屋が無い入口、無い図・部屋、内容が壊れている）の骨組み（結線図と配置図で共通）。
// 図の枠に文を出し、左のパネルは「管理」のタブだけ（作る）。開いたときに「管理」のタブを開く
export default function FrameOnly({ graph, current, panel, manage, notice, noticeLabel, children }: Props) {
  const { reveal } = panel
  useEffect(() => {
    reveal('manage')
  }, [reveal])
  const tabs: PanelTab[] = [{ id: 'manage', label: '管理', content: manage }]
  return (
    <Workspace
      placeId={graph.place.id}
      placeName={graph.place.name}
      current={current}
      rooms={current === 'plan' ? graph.rooms : undefined}
      diagrams={current === 'diagram' ? graph.diagrams : undefined}
      tabs={tabs}
      noticeLabel={noticeLabel}
      tab="manage"
      onTab={panel.setTab}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={notice}
    >
      <div className="workspace-empty">{children}</div>
    </Workspace>
  )
}
