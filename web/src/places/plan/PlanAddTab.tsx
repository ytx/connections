import { useId, useState } from 'react'
import DefinitionPanels from '../../definitions/panel/DefinitionPanels'
import FurnitureForm from './FurnitureForm'
import type { Plan, PlanCandidate } from './planModel'
import UnplacedList from './UnplacedList'
import type { PlanActions } from './usePlanActions'

type Props = { placeId: number; plan: Plan; candidates: PlanCandidate[]; actions: PlanActions }

// ケーブルは、部屋には置けない（サーバも 422 で断る）。置くボタンの代わりに出す文
export const CABLE_NOT_PLACEABLE_TEXT = 'ケーブルは、部屋には置けません'

// 配置図の、左のパネルの「足す」のタブ。上から、家具を足す（部屋の真ん中）、定義から置く（新しい実物を作って、この部屋の真ん中に置く。
// 結線図には載らない）、探して取り込む、置けるもの（置いていない実物、ほかの部屋の実物）。
// 足した家具・置いた実物は、選ばれて「選択」のタブに切り替わる（PlanEditor）。家具を足す欄は、足したら空に戻す
export default function PlanAddTab({ placeId, plan, candidates, actions }: Props) {
  const id = useId()
  const [added, setAdded] = useState(0)
  return (
    <>
      <section className="panel-section plan-add" aria-labelledby={id}>
        <h2 id={id}>家具を足す</h2>
        <FurnitureForm key={added} room={plan.room} actions={actions} onDone={() => setAdded((n) => n + 1)} />
      </section>
      <DefinitionPanels
        busy={actions.busy}
        onPlace={(d) => actions.createFromDefinition(d.id)}
        cannotPlace={(d) => (d.kind === 'cable' ? CABLE_NOT_PLACEABLE_TEXT : null)}
      />
      <UnplacedList placeId={placeId} candidates={candidates} actions={actions} />
    </>
  )
}
