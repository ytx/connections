import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { End, Graph } from '../types'
import AddItemDialog from './AddItemDialog'
import ConnectDialog from './ConnectDialog'
import ConnectionList from './ConnectionList'
import Diagram, { type DiagramView } from './Diagram'
import type { Box, Line, Move, Selection } from './model'
import { placeNear } from './placement'
import SelectionPanel from './SelectionPanel'
import { useDiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  onMove: (moves: Move[]) => void
  // graph の取り直し（位置の保存と重ならない時期に、ページが行う）
  refresh: () => void
}

type Dialog = null | { type: 'add' } | { type: 'connect'; ends: { a: End; b: End } }

// 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
function exists(selection: Selection, boxes: Box[], lines: Line[]): boolean {
  return selection.type === 'item'
    ? boxes.some((b) => b.itemId === selection.itemId)
    : lines.some((l) => l.key === selection.key)
}

// 結線図を編集する。置く、つなぐ（ダイアログ）、選んだものの操作（図の下のパネル）、結線の一覧。
// 並び（Tab の順）：操作のボタンと「一覧へ移る」→ ダイアログ・知らせ → 図 → 選んだものの操作 → 一覧
export default function Editor({ graph, boxes, lines, onMove, refresh }: Props) {
  const actions = useDiagramActions(graph.place.id, graph, refresh)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const viewRef = useRef<DiagramView | null>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const panel = useRef<HTMLElement>(null)
  const diagramBox = useRef<HTMLDivElement>(null)
  // 一覧の「選ぶ」から選んだときは、操作のパネルへフォーカスを移す
  const focusPanel = useRef(false)

  const current = selection && exists(selection, boxes, lines) ? selection : null
  useEffect(() => {
    if (current && focusPanel.current) panel.current?.focus()
    focusPanel.current = false
  }, [current])

  const position = () => {
    const view = viewRef.current
    return placeNear(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [])
  }
  const skipToList = (e: MouseEvent) => {
    e.preventDefault()
    listHeading.current?.focus()
  }
  const closeDialog = () => setDialog(null)

  return (
    <>
      <div className="diagram-toolbar">
        {/* 開いている間も無効にしない（無効にすると、フォーカスが外れ、閉じた後に戻す先が無くなる） */}
        <button type="button" aria-expanded={dialog?.type === 'add'} onClick={() => setDialog({ type: 'add' })}>
          実物を置く
        </button>
        <a href="#connection-list" onClick={skipToList}>
          一覧へ移る
        </a>
      </div>
      {dialog?.type === 'add' && (
        <AddItemDialog actions={actions} position={position} onDone={closeDialog} onCancel={closeDialog} />
      )}
      {dialog?.type === 'connect' && (
        <ConnectDialog
          graph={graph}
          boxes={boxes}
          ends={dialog.ends}
          actions={actions}
          onDone={closeDialog}
          onCancel={closeDialog}
          returnFocus={diagramBox}
        />
      )}
      {actions.message && (
        <p role="alert" className="error">
          {actions.message}
        </p>
      )}
      <div role="status" className={actions.notice.length > 0 ? 'notice diagram-notice' : 'diagram-notice-empty'}>
        {actions.notice.length > 0 && (
          <>
            <ul>
              {actions.notice.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
            <button type="button" onClick={actions.dismissNotice}>
              知らせを閉じる
            </button>
          </>
        )}
      </div>
      {graph.items.length === 0 ? (
        <p className="empty">実物を置いてください</p>
      ) : (
        <div ref={diagramBox} className="diagram-box" tabIndex={-1}>
          <Diagram
            boxes={boxes}
            lines={lines}
            onMove={onMove}
            selection={current}
            onSelectionChange={setSelection}
            onConnect={(a, b) => {
              if (!actions.busy) setDialog({ type: 'connect', ends: { a, b } })
            }}
            connectable={dialog === null && !actions.busy}
            viewRef={viewRef}
          />
        </div>
      )}
      {current && (
        <SelectionPanel
          key={current.type === 'item' ? `i${current.itemId}` : current.key}
          graph={graph}
          boxes={boxes}
          lines={lines}
          selection={current}
          actions={actions}
          onClose={() => {
            // パネルの中にフォーカスがあれば、一覧の見出しへ（パネルが消えて、フォーカスが行き場を失わないように）
            if (panel.current?.contains(document.activeElement)) listHeading.current?.focus()
            setSelection(null)
          }}
          panelRef={panel}
        />
      )}
      <ConnectionList
        graph={graph}
        boxes={boxes}
        lines={lines}
        actions={actions}
        headingRef={listHeading}
        onSelect={(s) => {
          focusPanel.current = true
          setSelection(s)
        }}
      />
    </>
  )
}
