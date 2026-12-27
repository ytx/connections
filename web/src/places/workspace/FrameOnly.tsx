import type { ReactNode } from 'react'
import { useModal } from '../../app/useModal'
import type { Graph } from '../types'
import type { Panel } from './usePanel'
import Workspace from './Workspace'

type Props = {
  graph: Graph
  current: 'diagram' | 'plan'
  panel: Panel
  // 図の枠の上の端の知らせ（移ってきた理由）と、その名前
  notice: ReactNode
  noticeLabel: string
  // 図の枠に出すもの（EmptyFrame、「部屋が見つかりません」など）
  children: ReactNode
}

// 図が出せないとき（結線図・部屋が無い入口、無い図・部屋、内容が壊れている）の骨組み（結線図と配置図で共通）。
// 図の枠に文を出す。左のパネルは出さない（中身にする図が無い。作る・変える・消すは、帯のメニューの管理のモーダル）
export default function FrameOnly({ graph, current, panel, notice, noticeLabel, children }: Props) {
  return (
    <Workspace
      placeId={graph.place.id}
      placeName={graph.place.name}
      current={current}
      rooms={current === 'plan' ? graph.rooms : undefined}
      diagrams={current === 'diagram' ? graph.diagrams : undefined}
      tabs={[]}
      noticeLabel={noticeLabel}
      tab={panel.tab}
      onTab={panel.setTab}
      upper={panel.upper}
      onUpper={panel.setUpper}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={notice}
    >
      <div className="workspace-empty">{children}</div>
    </Workspace>
  )
}

// 図・部屋が 1 つも無い入口の、図の枠の中身。「まだありません」と、管理のモーダル（?m=manage）を開くボタン
export function EmptyFrame({ createLabel }: { createLabel: string }) {
  const { open } = useModal()
  return (
    <>
      <p className="empty">まだありません</p>
      <button type="button" className="primary" aria-haspopup="dialog" onClick={() => open({ kind: 'manage' })}>
        {createLabel}
      </button>
    </>
  )
}
