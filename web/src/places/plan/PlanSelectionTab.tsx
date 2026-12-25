import type { RefObject } from 'react'
import type { Graph } from '../types'
import PaneFocus from '../workspace/PaneFocus'
import type { PlanSelection } from './Plan'
import type { Plan } from './planModel'
import PlanPanel from './PlanPanel'
import { roomTitle } from './paths'
import type { PlanActions } from './usePlanActions'

type Props = {
  graph: Graph
  plan: Plan
  // 選んでいるもの（図にあるものだけ）
  selection: PlanSelection | null
  actions: PlanActions
  onClose: () => void
  // 選んだものの見出し、選んだものの欄、何も選んでいないときの文、欄の中にフォーカスがあるか（workspace/useSelection）
  headingRef: RefObject<HTMLHeadingElement | null>
  paneRef: RefObject<HTMLElement | null>
  emptyRef: RefObject<HTMLParagraphElement | null>
  paneFocusedRef: RefObject<boolean>
}

// 配置図の、左のパネルの「選択」のタブ。選んだ家具・実物の内容と操作。
// 何も選んでいないときは、部屋の名前と大きさと、選び方の案内
export default function PlanSelectionTab({ graph, plan, selection, actions, onClose, headingRef, paneRef, emptyRef, paneFocusedRef }: Props) {
  if (selection === null) {
    return (
      <section className="panel-section" aria-label="部屋">
        <h2>{roomTitle(plan.room)}</h2>
        <p ref={emptyRef} tabIndex={-1} className="panel-empty">
          図の中の家具か実物を選んでください
        </p>
      </section>
    )
  }
  return (
    <PaneFocus focusedRef={paneFocusedRef}>
      <PlanPanel
        key={`${selection.type}-${selection.id}`}
        graph={graph}
        plan={plan}
        selection={selection}
        actions={actions}
        onClose={onClose}
        panelRef={paneRef}
        headingRef={headingRef}
      />
    </PaneFocus>
  )
}
