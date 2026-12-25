import { useRef, useState, type ReactNode } from 'react'
import type { End, Graph } from '../types'
import type { PanelTab } from '../workspace/usePanel'
import { usePanel } from '../workspace/usePanel'
import { useSelection } from '../workspace/useSelection'
import { useShowRequest } from '../workspace/useShowNodes'
import Workspace from '../workspace/Workspace'
import Diagram, { type DiagramView } from './Diagram'
import DiagramAddTab from './DiagramAddTab'
import DiagramListTab from './DiagramListTab'
import DiagramSelectionTab from './DiagramSelectionTab'
import type { Box, Line, Move, Selection } from './model'
import { placeNear } from './placement'
import { useDiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  boxes: Box[]
  lines: Line[]
  onMove: (moves: Move[]) => void
  // graph の取り直し（位置の保存と重ならない時期に、ページが行う）
  refresh: () => void
  // ページが出す知らせ（位置を保存できなかった、など）。図の枠の上の端に重ねる
  notice?: ReactNode
}

// 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
function exists(selection: Selection, boxes: Box[], lines: Line[]): boolean {
  return selection.type === 'item'
    ? boxes.some((b) => b.itemId === selection.itemId)
    : lines.some((l) => l.key === selection.key)
}

const keyOf = (s: Selection) => (s.type === 'item' ? `i${s.itemId}` : s.key)

// 結線図を編集する。図の画面の骨組み（Workspace）に載せる。図は画面いっぱい、操作は左のパネルのタブ：
// 「選択」（選んだものの操作、つなぎ方を選ぶ）、「一覧」（文字の一覧）、「足す」（定義から実物を作る）。
// 選んでいるもの、つなぎ方を選んでいる途中の両端は、ここで持つ（タブを替えても残る）。
// フォームの書きかけは、タブの中身を隠したまま残す形で持つ（SidePanel の Activity）
export default function Editor({ graph, boxes, lines, onMove, refresh, notice }: Props) {
  const actions = useDiagramActions(graph.place.id, graph, refresh)
  const panel = usePanel()
  const { reveal } = panel
  const [connecting, setConnecting] = useState<{ a: End; b: End } | null>(null)
  const viewRef = useRef<DiagramView | null>(null)
  const diagramBox = useRef<HTMLDivElement>(null)

  // 見せたい箱（図が、見えていなければ、倍率を変えずに見える位置へ動かす）
  const [show, showBoxes] = useShowRequest<number>()
  // 選んだものを、「選択」のタブに出し（たたんであれば開く）、図の中で見えるようにする。
  // 線は、両端の箱（ケーブルの箱は描かない）
  const showSelection = (s: Selection) => {
    reveal('selection')
    const line = s.type === 'line' ? lines.find((l) => l.key === s.key) : undefined
    showBoxes(s.type === 'item' ? [s.itemId] : line ? [line.from.item_id, line.to.item_id] : [])
  }
  // 図で何かを選んだら（押した、キーボードで選んだ）、「選択」のタブへ。選択を外しても、タブは変えない。
  // 箱を引いて動かすだけでは、選ばれない（Diagram の selectNodesOnDrag）ので、開かない
  const selected = useSelection<Selection>({ exists: (s) => exists(s, boxes, lines), keyOf, show: showSelection })
  const { current } = selected

  const position = () => {
    const view = viewRef.current
    return placeNear(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [])
  }
  const endConnecting = () => setConnecting(null)

  const tabs: PanelTab[] = [
    {
      id: 'selection',
      label: '選択',
      content: (
        <DiagramSelectionTab
          graph={graph}
          boxes={boxes}
          lines={lines}
          selection={current}
          connecting={connecting}
          actions={actions}
          onClose={selected.close}
          onConnectDone={endConnecting}
          onConnectCancel={endConnecting}
          returnFocus={diagramBox}
          headingRef={selected.headingRef}
          paneRef={selected.paneRef}
          emptyRef={selected.emptyRef}
          paneFocusedRef={selected.paneFocusedRef}
        />
      ),
    },
    {
      id: 'list',
      label: '一覧',
      content: (
        <DiagramListTab
          graph={graph}
          boxes={boxes}
          lines={lines}
          actions={actions}
          onSelect={selected.choose}
        />
      ),
    },
    { id: 'add', label: '足す', content: <DiagramAddTab actions={actions} position={position} /> },
  ]

  return (
    <Workspace
      placeId={graph.place.id}
      placeName={graph.place.name}
      current="diagram"
      rooms={graph.rooms}
      tabs={tabs}
      tab={panel.tab}
      onTab={panel.setTab}
      open={panel.open}
      onOpenChange={panel.setOpen}
      notice={
        <>
          {notice}
          {actions.message && (
            <p role="alert" className="error">
              {actions.message}
            </p>
          )}
          <div role="status" aria-label="結線図の知らせ" className={actions.notice.length > 0 ? 'notice diagram-notice' : 'diagram-notice-empty'}>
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
        </>
      }
    >
      {graph.items.length === 0 ? (
        <p className="empty workspace-empty">実物を置いてください</p>
      ) : (
        <div ref={diagramBox} className="diagram-box" tabIndex={-1}>
          <Diagram
            boxes={boxes}
            lines={lines}
            onMove={onMove}
            selection={current}
            onSelectionChange={selected.setSelection}
            onConnect={(a, b) => {
              if (actions.busy) return
              setConnecting({ a, b })
              reveal('selection')
              // 両端の箱を見せる（入りきらなければ、引き始めた側）
              showBoxes([a.item_id, b.item_id])
            }}
            onPick={selected.pick}
            show={show}
            connectable={connecting === null && !actions.busy}
            viewRef={viewRef}
            reveal={actions.placed}
            onRevealed={actions.clearPlaced}
          />
        </div>
      )}
    </Workspace>
  )
}
