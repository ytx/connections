import { Activity, type RefObject } from 'react'
import type { End, Graph } from '../types'
import ConnectDialog from './ConnectDialog'
import type { Box, Line, Selection } from './model'
import SelectionPanel from './SelectionPanel'
import type { DiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  // 選んでいるもの（図にあるものだけ）と、つなぎ方を選んでいる途中の両端
  selection: Selection | null
  connecting: { a: End; b: End } | null
  actions: DiagramActions
  onClose: () => void
  onConnectDone: () => void
  onConnectCancel: () => void
  // つなぎ終えた・やめた後に、フォーカスを戻す先（引く前のフォーカスが無いとき）
  returnFocus: RefObject<HTMLElement | null>
  // 選んだものの見出し、選んだものの欄、何も選んでいないときの文（Editor がフォーカスを移す先）
  headingRef: RefObject<HTMLHeadingElement | null>
  paneRef: RefObject<HTMLElement | null>
  emptyRef: RefObject<HTMLParagraphElement | null>
  // 選んだものの欄の中にフォーカスがあるか（欄が消えたときに、フォーカスを移すため。Editor が読む）
  paneFocusedRef: RefObject<boolean>
}

// 結線図の、左のパネルの「選択」のタブ。つなぎ方を選んでいる途中なら、その内容を出す。
// 選んでいるものの内容は、つなぎ方を選んでいる間も、隠したまま残す（書きかけの名前や長さを消さない）。
// どちらでもなければ、選び方の案内
export default function DiagramSelectionTab(props: Props) {
  const { graph, boxes, lines, selection, connecting, actions, headingRef, paneRef, emptyRef, paneFocusedRef } = props
  const connectKey = connecting
    ? `${connecting.a.item_id}-${connecting.a.port_id}-${connecting.b.item_id}-${connecting.b.port_id}`
    : null
  return (
    <>
      {connecting && (
        <ConnectDialog
          key={connectKey}
          graph={graph}
          boxes={boxes}
          ends={connecting}
          actions={actions}
          onDone={props.onConnectDone}
          onCancel={props.onConnectCancel}
          returnFocus={props.returnFocus}
        />
      )}
      {selection && (
        <Activity mode={connecting ? 'hidden' : 'visible'}>
          <div
            onFocus={() => (paneFocusedRef.current = true)}
            onBlur={(e) => {
              // 外へ移ったときだけ。欄が消えて外れたとき（移る先が無い）は、覚えたままにする
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) paneFocusedRef.current = false
            }}
          >
            <SelectionPanel
              key={selection.type === 'item' ? `i${selection.itemId}` : selection.key}
              graph={graph}
              boxes={boxes}
              lines={lines}
              selection={selection}
              actions={actions}
              onClose={props.onClose}
              panelRef={paneRef}
              headingRef={headingRef}
            />
          </div>
        </Activity>
      )}
      {!connecting && !selection && (
        <p ref={emptyRef} tabIndex={-1} className="panel-empty">
          図の中の箱か線を選んでください
        </p>
      )}
    </>
  )
}
