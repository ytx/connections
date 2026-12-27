import type { RefObject } from 'react'
import type { Graph } from '../types'
import PaneFocus from '../workspace/PaneFocus'
import type { PlanSelection } from './Plan'
import type { Plan } from './planModel'
import PlanPanel from './PlanPanel'
import type { PlanActions } from './usePlanActions'

type Props = {
  graph: Graph
  plan: Plan
  // 種類で絞る前の中身（ケーブルの距離と警告に使う）
  whole: Plan
  // 選んでいるもの（家具はこの部屋のもの。実物は場所にあるもの）
  selection: PlanSelection | null
  actions: PlanActions
  onClose: () => void
  // 選び直す（「つながり」の行から、そのケーブルを）
  onSelect: (selection: PlanSelection) => void
  // 選んだものの見出し、選んだものの欄、何も選んでいないときの文、欄の中にフォーカスがあるか（workspace/useSelection）
  headingRef: RefObject<HTMLHeadingElement | null>
  paneRef: RefObject<HTMLElement | null>
  emptyRef: RefObject<HTMLParagraphElement | null>
  paneFocusedRef: RefObject<boolean>
}

// 配置図の、左のパネルの「詳細」（広い幅では下の段、狭い幅ではタブ）。選んだ家具・実物・ケーブルの内容と操作。
// 何も選んでいないときは、空（設計書 5.14。部屋の名前と大きさは、管理のモーダルで見る・変える）。
// 選び方の案内は、読み上げだけに残す。入れ物の段落は、詳細の高さいっぱいの、目に見えない焦点の置き場
// （Esc で選ぶのをやめた後などに、ここへ焦点を移す。焦点の輪は、詳細の内側の縁に出る。index.css の .panel-empty-target）
export default function PlanSelectionTab({ graph, plan, whole, selection, actions, onClose, onSelect, headingRef, paneRef, emptyRef, paneFocusedRef }: Props) {
  if (selection === null) {
    return (
      <p ref={emptyRef} tabIndex={-1} className="panel-empty panel-empty-target">
        <span className="visually-hidden">図の中の家具か実物を選んでください</span>
      </p>
    )
  }
  return (
    <PaneFocus focusedRef={paneFocusedRef}>
      <PlanPanel
        key={`${selection.type}-${selection.id}`}
        graph={graph}
        plan={plan}
        whole={whole}
        selection={selection}
        actions={actions}
        onClose={onClose}
        onSelect={onSelect}
        panelRef={paneRef}
        headingRef={headingRef}
      />
    </PaneFocus>
  )
}
