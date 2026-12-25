import { useEffect, useRef, useState } from 'react'
import type { Graph } from '../types'
import FurnitureForm from './FurnitureForm'
import Plan, { type PlanSelection } from './Plan'
import PlanList from './PlanList'
import type { Plan as PlanData } from './planModel'
import PlanPanel from './PlanPanel'
import UnplacedList from './UnplacedList'
import { usePlanActions } from './usePlanActions'
import { usePlanSave } from './usePlanSave'

// 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
function exists(selection: PlanSelection, plan: PlanData): boolean {
  return selection.type === 'furniture' ? plan.furniture.some((f) => f.id === selection.id) : plan.placed.some((p) => p.item.id === selection.id)
}

// 1 つの部屋の配置図を編集する。動かして保存する（Plan と usePlanSave）、家具を足す、選んだものの操作（PlanPanel）、
// 置けるものの一覧（UnplacedList）、図の下の文字の一覧（PlanList）。
// 並び（Tab の順）：「家具を足す」→ 知らせ → 図 → 足すフォーム・選んだものの操作・置けるもの → 文字の一覧。
// 操作は図の下に置く（狭い画面で、図を画面の外へ押し出さない。広ければ CSS で 2 列に並べる）
export default function PlanEditor({ graph, plan }: { graph: Graph; plan: PlanData }) {
  const placeId = graph.place.id
  const save = usePlanSave(placeId, plan.room.id)
  const actions = usePlanActions(placeId, plan.room, save.refresh)
  const [selection, setSelection] = useState<PlanSelection | null>(null)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const planBox = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  // パネルの中にフォーカスがあるか（パネルが消えたときに、フォーカスを移すため）
  const panelFocused = useRef(false)

  const current = selection && exists(selection, plan) ? selection : null
  // 選んでいたものが無くなったら（消した、外した、ほかの画面で消された）、選択の状態も消す。描く中で消し、フォーカスは effect で移す
  const [dropped, setDropped] = useState(0)
  if (selection !== null && current === null) {
    setSelection(null)
    setDropped((n) => n + 1)
  }
  // パネルの中にあったフォーカスは、図の枠へ（パネルを閉じたときと同じ先）
  useEffect(() => {
    if (dropped === 0) return
    const lost = document.activeElement === null || document.activeElement === document.body
    if (panelFocused.current && lost) planBox.current?.focus()
    panelFocused.current = false
  }, [dropped])

  const closeAdding = () => {
    setAdding(false)
    addButton.current?.focus()
  }

  return (
    <>
      <div className="plan-toolbar">
        <button type="button" ref={addButton} aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          家具を足す
        </button>
      </div>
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
      <div className="plan-editor">
        <div ref={planBox} className="plan-box" tabIndex={-1}>
          <Plan
            plan={plan}
            onMove={save.onMove}
            selection={current}
            onSelectionChange={setSelection}
            reveal={actions.placed}
            onRevealed={actions.clearPlaced}
          />
        </div>
        <div className="plan-side">
          {adding && (
            <section className="plan-side-section plan-add" aria-label="家具を足す">
              <h2>家具を足す</h2>
              <FurnitureForm room={plan.room} actions={actions} onDone={closeAdding} onCancel={closeAdding} focusOnOpen />
            </section>
          )}
          {current && (
            <div
              onFocus={() => (panelFocused.current = true)}
              onBlur={(e) => {
                // 外へ移ったときだけ。パネルが消えて外れたとき（移る先が無い）は、覚えたままにする
                if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) panelFocused.current = false
              }}
            >
              <PlanPanel
                key={`${current.type}-${current.id}`}
                graph={graph}
                plan={plan}
                selection={current}
                actions={actions}
                onClose={() => {
                  // パネルの中にフォーカスがあれば、図の枠へ（パネルが消えて、フォーカスが行き場を失わないように）
                  if (panel.current?.contains(document.activeElement)) planBox.current?.focus()
                  setSelection(null)
                }}
                panelRef={panel}
              />
            </div>
          )}
          <UnplacedList placeId={placeId} candidates={plan.unplaced} actions={actions} />
        </div>
      </div>
      <PlanList plan={plan} />
    </>
  )
}
