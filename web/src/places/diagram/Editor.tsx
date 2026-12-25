import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { End, Graph } from '../types'
import type { PanelTab } from '../workspace/usePanel'
import { usePanel } from '../workspace/usePanel'
import Workspace from '../workspace/Workspace'
import Diagram, { type DiagramView } from './Diagram'
import DiagramAddTab from './DiagramAddTab'
import DiagramListTab from './DiagramListTab'
import DiagramSelectionTab from './DiagramSelectionTab'
import type { Box, Line, Move, Selection } from './model'
import { placeNear } from './placement'
import { useDiagramActions } from './useDiagramActions'
import type { ShowRequest } from './useDiagramView'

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
  const [selection, setSelection] = useState<Selection | null>(null)
  const [connecting, setConnecting] = useState<{ a: End; b: End } | null>(null)
  const viewRef = useRef<DiagramView | null>(null)
  const diagramBox = useRef<HTMLDivElement>(null)
  // 「選択」のタブの中の、フォーカスを移す先
  const selectionHeading = useRef<HTMLHeadingElement>(null)
  const selectionPane = useRef<HTMLElement>(null)
  const emptyText = useRef<HTMLParagraphElement>(null)
  // 一覧の「選ぶ」から選んだときは、選んだものの見出しへフォーカスを移す
  const focusHeading = useRef(false)
  // 選んだものの欄が消えた後に、何も選んでいないときの文へフォーカスを移す
  const focusEmpty = useRef(false)
  // 選んだものの欄の中にフォーカスがあるか（欄が消えたときに、フォーカスを移すため）
  const paneFocused = useRef(false)

  const current = selection && exists(selection, boxes, lines) ? selection : null
  // 見せたい箱（図が、見えていなければ、倍率を変えずに見える位置へ動かす）
  const [show, setShow] = useState<ShowRequest | null>(null)
  const showBoxes = (ids: number[]) => setShow((prev) => ({ ids, seq: (prev?.seq ?? 0) + 1 }))
  // 選んだものを、「選択」のタブに出し（たたんであれば開く）、図の中で見えるようにする。
  // 線は、両端の箱（ケーブルの箱は描かない）
  const showSelection = (s: Selection) => {
    reveal('selection')
    const line = s.type === 'line' ? lines.find((l) => l.key === s.key) : undefined
    showBoxes(s.type === 'item' ? [s.itemId] : line ? [line.from.item_id, line.to.item_id] : [])
  }
  // 下の effect が読む、いまの値（effect を、選んでいるものの key が変わったときだけ走らせるため）
  const latest = useRef({ current, showSelection })
  useEffect(() => {
    latest.current = { current, showSelection }
  })
  // 図で何かを選んだら（押した、キーボードで選んだ）、「選択」のタブへ。選択を外しても、タブは変えない。
  // 箱を引いて動かすだけでは、選ばれない（Diagram の selectNodesOnDrag）ので、開かない
  const selectedKey = current ? keyOf(current) : null
  useEffect(() => {
    // 選んでいるものが変わったときだけ（同じものを押し直したときは、onPick が受け持つ）
    const { current: now, showSelection: showNow } = latest.current
    if (selectedKey !== null && now) showNow(now)
  }, [selectedKey])
  useEffect(() => {
    if (current && focusHeading.current) selectionHeading.current?.focus()
    focusHeading.current = false
    if (!current && focusEmpty.current) emptyText.current?.focus()
    focusEmpty.current = false
  }, [current])

  // 選んでいたものが無くなったら（替えた、ほかの画面で消された、一覧で外した）、選択の状態も消す
  // （後で同じ key の線ができても、欄が勝手に開かないように）。描く中で消し、フォーカスは effect で移す
  const [dropped, setDropped] = useState(0)
  if (selection !== null && current === null) {
    setSelection(null)
    setDropped((n) => n + 1)
  }
  // 欄の中にあったフォーカスは、何も選んでいないときの文へ（「選ぶのをやめる」と同じ先）
  useEffect(() => {
    if (dropped === 0) return
    const lost = document.activeElement === null || document.activeElement === document.body
    if (paneFocused.current && lost) emptyText.current?.focus()
    paneFocused.current = false
  }, [dropped])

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
          onClose={() => {
            // 欄の中にフォーカスがあれば、何も選んでいないときの文へ（欄が消えて、フォーカスが行き場を失わないように）
            if (selectionPane.current?.contains(document.activeElement)) focusEmpty.current = true
            setSelection(null)
          }}
          onConnectDone={endConnecting}
          onConnectCancel={endConnecting}
          returnFocus={diagramBox}
          headingRef={selectionHeading}
          paneRef={selectionPane}
          emptyRef={emptyText}
          paneFocusedRef={paneFocused}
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
          onSelect={(s) => {
            focusHeading.current = true
            setSelection(s)
            showSelection(s)
          }}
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
            onSelectionChange={setSelection}
            onConnect={(a, b) => {
              if (actions.busy) return
              setConnecting({ a, b })
              reveal('selection')
              // 両端の箱を見せる（入りきらなければ、引き始めた側）
              showBoxes([a.item_id, b.item_id])
            }}
            onPick={showSelection}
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
