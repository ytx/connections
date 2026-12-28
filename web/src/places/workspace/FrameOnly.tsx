import type { ReactNode } from 'react'
import { useModal } from '../../app/useModal'
import { useReadOnly } from '../readOnly'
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
  // 帯の「…を管理…」と、場所を選ぶボタンを出すか（TopBar の manage、places。既定は、どちらも出す）
  manage?: boolean
  places?: boolean
}

// 図が出せないとき（結線図・部屋が無い入口、無い図・部屋、内容が壊れている）の骨組み（結線図と配置図で共通）。
// 図の枠に文を出す。左のパネルは出さない（中身にする図が無い。作る・変える・消すは、帯のメニューの管理のモーダル）
export default function FrameOnly({ graph, current, panel, notice, noticeLabel, children, manage, places }: Props) {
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
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={notice}
      manage={manage}
      places={places}
    >
      <div className="workspace-empty">{children}</div>
    </Workspace>
  )
}

// 図・部屋が 1 つも無い入口の、図の枠の中身。「まだありません」と、管理のモーダル（?m=manage）を開くボタン。
// 読み取り専用のときは、ボタンを出さず、readOnlyText（例「結線図は、まだありません」）だけ
export function EmptyFrame({ createLabel, readOnlyText = 'まだありません' }: { createLabel: string; readOnlyText?: string }) {
  const { open } = useModal()
  const readOnly = useReadOnly()
  if (readOnly) return <p className="empty">{readOnlyText}</p>
  return (
    <>
      <p className="empty">まだありません</p>
      <button type="button" className="primary" aria-haspopup="dialog" onClick={() => open({ kind: 'manage' })}>
        {createLabel}
      </button>
    </>
  )
}
