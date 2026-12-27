import type { Family } from '../families'
import type { Graph } from '../types'
import FilterNote from '../workspace/FilterNote'
import ConnectionList from './ConnectionList'
import type { Box, Line, Selection, Stub } from './model'
import type { DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  stubs: Stub[]
  actions: DiagramActions
  // 行の名前を押した（Editor が「詳細」に出す）
  onSelect: (selection: Selection) => void
  // 選んでいるもの（その行に印）
  selected: Selection | null
  // 種類で絞っている仲間（lines と stubs は、もう絞ってある）
  only: Family | null
}

// 結線図の、左のパネルの「一覧」のタブ。開いている図と同じ内容を、文で読める一覧（実物と結線。相手がこの図に無い線も）。
// 種類で絞っていれば、図と同じ線だけになり、上に、絞っていることと、やめるリンクを出す
export default function DiagramListTab({ only, ...props }: Props) {
  return (
    <>
      <FilterNote only={only} />
      <ConnectionList {...props} filtered={only !== null} />
    </>
  )
}
