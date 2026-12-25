import type { Graph } from '../types'
import ConnectionList from './ConnectionList'
import type { Box, Line, Selection } from './model'
import type { DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  actions: DiagramActions
  // 行の「選ぶ」（Editor が「選択」のタブへ切り替える）
  onSelect: (selection: Selection) => void
}

// 結線図の、左のパネルの「一覧」のタブ。図と同じ内容を、文で読める一覧（実物と結線）
export default function DiagramListTab(props: Props) {
  return <ConnectionList {...props} />
}
