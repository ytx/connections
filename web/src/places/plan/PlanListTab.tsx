import type { PlanSelection } from './Plan'
import PlanList from './PlanList'
import type { Plan } from './planModel'

type Props = {
  plan: Plan
  // 行の「選ぶ」（PlanEditor が「選択」のタブへ切り替える）
  onSelect: (selection: PlanSelection) => void
}

// 配置図の、左のパネルの「一覧」のタブ。図と同じ内容を、文で読める一覧（置いてあるもの、線と距離、別の部屋へ）
export default function PlanListTab({ plan, onSelect }: Props) {
  return <PlanList plan={plan} onSelect={onSelect} />
}
