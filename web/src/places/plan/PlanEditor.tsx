import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import type { Graph } from '../types'
import type { Panel, PanelTab } from '../workspace/usePanel'
import { useSelection } from '../workspace/useSelection'
import { useShowRequest } from '../workspace/useShowNodes'
import Workspace from '../workspace/Workspace'
import Plan, { type PlanSelection } from './Plan'
import PlanAddTab from './PlanAddTab'
import PlanListTab from './PlanListTab'
import PlanManageTab from './PlanManageTab'
import type { Plan as PlanData } from './planModel'
import PlanSelectionTab from './PlanSelectionTab'
import { usePlanActions } from './usePlanActions'
import { usePlanSave } from './usePlanSave'

// 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
function exists(selection: PlanSelection, plan: PlanData): boolean {
  return selection.type === 'furniture' ? plan.furniture.some((f) => f.id === selection.id) : plan.placed.some((p) => p.item.id === selection.id)
}

const keyOf = (s: PlanSelection) => `${s.type}-${s.id}`

type Props = {
  graph: Graph
  plan: PlanData
  // 左のパネルの開閉とタブ（PlanPage が持つ。部屋を切り替えても、開いているタブは変えない）
  panel: Panel
  // ページが出す知らせ（部屋が別の画面で消されて、移ってきた理由）。図の枠の上の端に重ねる
  notice?: ReactNode
}

// 1 つの部屋の配置図を編集する。図の画面の骨組み（Workspace）に載せる。図は画面いっぱい、操作は左のパネルのタブ：
// 「選択」（選んだ家具・実物の操作。何も選んでいなければ部屋の名前と大きさ）、「一覧」（文字の一覧）、
// 「足す」（家具を足す、置けるもの）、「管理」（部屋を変える・消す・足す）。
// 選んでいるものは、ここで持つ（タブを替えても残る）。選ぶと「選択」に切り替わり、選んだ箱を図の枠の中に見せる
// （結線図と同じ部品。workspace/useSelection、useShowNodes）。
// 部屋が別の画面で消されていたときは、どの操作でも、usePlanActions の recheck が、理由の文を持って入口へ移る
export default function PlanEditor({ graph, plan, panel, notice }: Props) {
  const placeId = graph.place.id
  // 位置の保存の失敗も、部屋が消されていないかを確かめる（recheck は、保存の取り直しを待つ refresh を使うので、後で作る）
  const recheck = useRef(() => {})
  const onSaveFailed = useCallback(() => recheck.current(), [])
  const save = usePlanSave(placeId, plan.room.id, onSaveFailed)
  const actions = usePlanActions(placeId, plan.room, save.refresh, save.rotate, save.checkRotation)
  useEffect(() => {
    recheck.current = actions.recheck
  }, [actions.recheck])

  const { reveal } = panel
  const [show, showNodes] = useShowRequest<PlanSelection>()
  // 選んだものを、「選択」のタブに出し（たたんであれば開く）、図の中で見えるようにする
  const showSelection = (s: PlanSelection) => {
    reveal('selection')
    showNodes([s])
  }
  const selected = useSelection<PlanSelection>({ exists: (s) => exists(s, plan), keyOf, show: showSelection })

  // 足した家具・置いた実物が図に現れたら、それを選ぶ（「選択」に切り替わり、見出しへフォーカス。図の枠の中に見せる）
  const choose = useRef(selected.choose)
  useEffect(() => {
    choose.current = selected.choose
  })
  const { placed, clearPlaced } = actions
  useEffect(() => {
    if (placed === null || !exists(placed, plan)) return
    clearPlaced()
    choose.current(placed)
  }, [placed, plan, clearPlaced])

  const tabs: PanelTab[] = [
    {
      id: 'selection',
      label: '選択',
      content: (
        <PlanSelectionTab
          graph={graph}
          plan={plan}
          selection={selected.current}
          actions={actions}
          onClose={selected.close}
          headingRef={selected.headingRef}
          paneRef={selected.paneRef}
          emptyRef={selected.emptyRef}
          paneFocusedRef={selected.paneFocusedRef}
        />
      ),
    },
    { id: 'list', label: '一覧', content: <PlanListTab plan={plan} onSelect={selected.choose} /> },
    { id: 'add', label: '足す', content: <PlanAddTab placeId={placeId} plan={plan} candidates={plan.unplaced} actions={actions} /> },
    { id: 'manage', label: '管理', content: <PlanManageTab placeId={placeId} rooms={graph.rooms} room={plan.room} onGone={actions.recheck} /> },
  ]

  return (
    <Workspace
      placeId={placeId}
      placeName={graph.place.name}
      current="plan"
      rooms={graph.rooms}
      roomId={plan.room.id}
      tabs={tabs}
      noticeLabel="配置図の知らせ"
      tab={panel.tab}
      onTab={panel.setTab}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={
        <>
          {notice}
          {save.failed && (
            <p role="alert" className="error">
              位置を保存できませんでした
            </p>
          )}
          {actions.message && (
            <p role="alert" className="error">
              {actions.message}
            </p>
          )}
        </>
      }
    >
      <Plan
        plan={plan}
        onMove={save.onMove}
        flushRef={save.flushRef}
        selection={selected.current}
        onSelectionChange={selected.setSelection}
        onPick={selected.pick}
        show={show}
      />
    </Workspace>
  )
}
