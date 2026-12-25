import AddItemDialog from './AddItemDialog'
import type { DiagramActions } from './useDiagramActions'

type Props = {
  actions: DiagramActions
  // 置く位置（図の座標、整数）
  position: () => { x: number; y: number }
}

// 結線図の、左のパネルの「足す」のタブ。自分の定義から実物を作って、図に置く
export default function DiagramAddTab({ actions, position }: Props) {
  return <AddItemDialog actions={actions} position={position} />
}
