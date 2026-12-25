import type { Graph } from '../types'
import ConnectionList from './ConnectionList'
import type { Box, Line, Selection, Stub } from './model'
import type { DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  stubs: Stub[]
  actions: DiagramActions
  // 行の「選ぶ」（Editor が「選択」のタブへ切り替える）
  onSelect: (selection: Selection) => void
}

// 結線図の、左のパネルの「一覧」のタブ。開いている図と同じ内容を、文で読める一覧（実物と結線。相手がこの図に無い線も）
export default function DiagramListTab(props: Props) {
  return <ConnectionList {...props} />
}
