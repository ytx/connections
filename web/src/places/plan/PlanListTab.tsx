import type { PlanSelection } from './Plan'
import FilterNote from '../workspace/FilterNote'
import PlanList from './PlanList'
import type { Plan } from './planModel'

type Props = {
  plan: Plan
  // 行の名前を押した（PlanEditor が「詳細」に出す）
  onSelect: (selection: PlanSelection) => void
  // 選んでいるもの（その行に印）
  selected: PlanSelection | null
}

// 配置図の、左のパネルの「一覧」のタブ。図と同じ内容を、文で読める一覧（置いてあるもの、線と距離、別の部屋へ）。
// 種類で絞っていれば（plan.only）、図と同じ線だけになり、上に、絞っていることと、やめるリンクを出す
export default function PlanListTab({ plan, onSelect, selected }: Props) {
  return (
    <>
      <FilterNote only={plan.only} />
      <PlanList plan={plan} onSelect={onSelect} selected={selected} />
    </>
  )
}
