import { useId, useState } from 'react'
import FurnitureForm from './FurnitureForm'
import type { Plan, PlanCandidate } from './planModel'
import UnplacedList from './UnplacedList'
import type { PlanActions } from './usePlanActions'

type Props = { placeId: number; plan: Plan; candidates: PlanCandidate[]; actions: PlanActions }

// 配置図の、左のパネルの「足す」のタブ。家具を足す（部屋の真ん中）と、置けるもの（置いていない実物、ほかの部屋の実物）。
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
      <UnplacedList placeId={placeId} candidates={candidates} actions={actions} />
    </>
  )
}
