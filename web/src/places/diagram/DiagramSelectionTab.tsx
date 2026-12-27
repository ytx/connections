import type { RefObject } from 'react'
import type { Graph, GraphDiagram } from '../types'
import PaneFocus from '../workspace/PaneFocus'
import type { Box, Line, Selection, Stub } from './model'
import { StubPanel } from './OnOtherDiagram'
import SelectionPanel from './SelectionPanel'
import type { DiagramActions, Outcome } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  stubs: Stub[]
  // 開いている図（印の相手が載っている図へのリンクに使う、場所の図の一覧）と、相手を載せる位置
  diagrams: GraphDiagram[]
  position: () => { x: number; y: number }
  // 選んでいるもの（図にあるもの。実物は、箱が無くても、場所にあれば）
  selection: Selection | null
  actions: DiagramActions
  onClose: () => void
  // 選び直す（詳細の「つながり」の行。Editor が、一覧から選ぶのと同じ道を渡す）
  onSelect: (selection: Selection) => void
  // 実物のフォームに書きかけがあるか（入力のたびに来る。Editor が、つないだ線を選ぶかを決めるのに使う）
  onDraft?: (dirty: boolean) => void
  // 選んだものの見出し、選んだものの欄、何も選んでいないときの文（Editor がフォーカスを移す先）
  headingRef: RefObject<HTMLHeadingElement | null>
  paneRef: RefObject<HTMLElement | null>
  emptyRef: RefObject<HTMLParagraphElement | null>
  // 選んだものの欄の中にフォーカスがあるか（欄が消えたときに、フォーカスを移すため。Editor が読む）
  paneFocusedRef: RefObject<boolean>
  // 箱の無い実物を、この図に載せる（載せられる実物か）
  putOn: (itemId: number) => Promise<Outcome>
  canPutOn: (itemId: number) => boolean
}

// 結線図の、左のパネルの「詳細」（広い幅では下の段、狭い幅ではタブ）。
// 選んだものが相手の印なら、相手の名前と「この図に載せる」（OnOtherDiagram の StubPanel）。
// 箱や線なら、その操作（SelectionPanel）。何も選んでいなければ、空（設計書 5.14）。
// 選び方の案内は、読み上げだけに残す。入れ物の段落は、詳細の高さいっぱいの、目に見えない焦点の置き場
// （「選ぶのをやめる」などの後に、ここへ焦点を移す。焦点の輪は、詳細の内側の縁に出る。index.css の .panel-empty-target）
export default function DiagramSelectionTab(props: Props) {
  const { graph, boxes, lines, stubs, selection, actions, headingRef, paneRef, emptyRef, paneFocusedRef } = props
  const stub = selection?.type === 'stub' ? stubs.find((s) => s.key === selection.key) : undefined
  if (!selection) {
    return (
      <p ref={emptyRef} tabIndex={-1} className="panel-empty panel-empty-target">
        <span className="visually-hidden">図の中の箱か線を選んでください</span>
      </p>
    )
  }
  return (
    <PaneFocus focusedRef={paneFocusedRef}>
      {stub ? (
        <StubPanel
          key={stub.key}
          stub={stub}
          boxes={boxes}
          diagrams={props.diagrams}
          placeId={graph.place.id}
          actions={actions}
          position={props.position}
          onClose={props.onClose}
          panelRef={paneRef}
          headingRef={headingRef}
        />
      ) : (
        <SelectionPanel
          key={selection.type === 'item' ? `i${selection.itemId}` : selection.key}
          graph={graph}
          boxes={boxes}
          lines={lines}
          stubs={stubs}
          selection={selection}
          actions={actions}
          onClose={props.onClose}
          onSelect={props.onSelect}
          onDraft={props.onDraft}
          panelRef={paneRef}
          headingRef={headingRef}
          putOn={props.putOn}
          canPutOn={props.canPutOn}
        />
      )}
    </PaneFocus>
  )
}
