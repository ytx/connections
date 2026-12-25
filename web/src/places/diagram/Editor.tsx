import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { Family } from '../families'
import type { End, Graph, GraphDiagram } from '../types'
import type { Panel, PanelTab } from '../workspace/usePanel'
import { useSelection } from '../workspace/useSelection'
import { useShowRequest } from '../workspace/useShowNodes'
import Workspace from '../workspace/Workspace'
import Diagram, { type DiagramView } from './Diagram'
import DiagramAddTab from './DiagramAddTab'
import DiagramListTab from './DiagramListTab'
import DiagramManageTab from './DiagramManageTab'
import DiagramSelectionTab from './DiagramSelectionTab'
import { offDiagram, type Box, type Line, type Move, type Selection, type Stub } from './model'
import { placeMany, placeNear } from './placement'
import { useDiagramActions } from './useDiagramActions'

type Props = {
  graph: Graph
  // 開いている結線図と、その箱、線、相手の印（toDiagram）
  diagram: GraphDiagram
  boxes: Box[]
  lines: Line[]
  stubs: Stub[]
  // 種類で絞っている仲間（boxes、lines、stubs は、もう絞ってある。narrow）。null はすべて
  only: Family | null
  // 箱を動かし終えた（ページが、この図の位置として保存する）
  onMove: (moves: Move[]) => void
  // graph の取り直し（位置の保存と重ならない時期に、ページが行う）
  refresh: () => void
  // 取り直して、この図が別の画面で消されていたら、理由の文を持って入口へ移る（useRecheck）
  recheck: () => void
  // 左のパネルの開閉とタブ（ページが持つ。図を切り替えても、開いているタブは変えない）
  panel: Panel
  // ページが出す知らせ（位置を保存できなかった、移ってきた理由、など）。図の枠の上の端に重ねる
  notice?: ReactNode
}

// 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
function exists(selection: Selection, boxes: Box[], lines: Line[], stubs: Stub[]): boolean {
  if (selection.type === 'item') return boxes.some((b) => b.itemId === selection.itemId)
  if (selection.type === 'line') return lines.some((l) => l.key === selection.key)
  return stubs.some((s) => s.key === selection.key)
}

const keyOf = (s: Selection) => (s.type === 'item' ? `i${s.itemId}` : s.key)

// 1 枚の結線図を編集する。図の画面の骨組み（Workspace）に載せる。図は画面いっぱい、操作は左のパネルのタブ：
// 「選択」（選んだものの操作、つなぎ方を選ぶ、相手の印）、「一覧」（文字の一覧）、
// 「足す」（この図に無い実物を載せる、定義から実物を作る）、「管理」（図を作る、名前を変える、消す）。
// 選んでいるもの、つなぎ方を選んでいる途中の両端は、ここで持つ（タブを替えても残る）。図を切り替えると、ページが作り直す。
// フォームの書きかけは、タブの中身を隠したまま残す形で持つ（SidePanel の Activity）
export default function Editor({ graph, diagram, boxes, lines, stubs, only, onMove, refresh, recheck, panel, notice }: Props) {
  const actions = useDiagramActions(graph.place.id, diagram.id, graph, refresh, recheck, only)
  const { reveal } = panel
  const off = useMemo(() => offDiagram(graph, diagram.id), [graph, diagram.id])
  const [connecting, setConnecting] = useState<{ a: End; b: End } | null>(null)
  const viewRef = useRef<DiagramView | null>(null)
  const diagramBox = useRef<HTMLDivElement>(null)

  // 見せたい箱（図が、見えていなければ、倍率を変えずに見える位置へ動かす）
  const [show, showBoxes] = useShowRequest<number>()
  // 選んだものを、「選択」のタブに出し（たたんであれば開く）、図の中で見えるようにする。
  // 線は、両端の箱（ケーブルの箱は描かない）。相手の印は、印のある箱
  const showSelection = (s: Selection) => {
    reveal('selection')
    if (s.type === 'item') return showBoxes([s.itemId])
    if (s.type === 'stub') {
      const stub = stubs.find((x) => x.key === s.key)
      return showBoxes(stub ? [stub.itemId] : [])
    }
    const line = lines.find((l) => l.key === s.key)
    showBoxes(line ? [line.from.item_id, line.to.item_id] : [])
  }
  // 図で何かを選んだら（押した、キーボードで選んだ）、「選択」のタブへ。選択を外しても、タブは変えない。
  // 箱を引いて動かすだけでは、選ばれない（Diagram の selectNodesOnDrag）ので、開かない
  const selected = useSelection<Selection>({ exists: (s) => exists(s, boxes, lines, stubs), keyOf, show: showSelection })
  const { current } = selected

  // 置く・載せる位置。見えている範囲の中央の近くの、空いている所（ほかの箱と重ならない）
  const position = () => {
    const view = viewRef.current
    return placeNear(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [])
  }
  const positions = (n: number) => {
    const view = viewRef.current
    return placeMany(view?.center() ?? { x: 0, y: 0 }, view?.rects() ?? [], n)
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
          stubs={stubs}
          diagrams={graph.diagrams}
          position={position}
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
          stubs={stubs}
          actions={actions}
          onSelect={selected.choose}
          only={only}
        />
      ),
    },
    {
      id: 'add',
      label: '足す',
      content: <DiagramAddTab graph={graph} off={off} actions={actions} position={position} positions={positions} />,
    },
    {
      id: 'manage',
      label: '管理',
      content: <DiagramManageTab placeId={graph.place.id} diagrams={graph.diagrams} diagram={diagram} onGone={recheck} />,
    },
  ]

  return (
    <Workspace
      placeId={graph.place.id}
      placeName={graph.place.name}
      current="diagram"
      diagrams={graph.diagrams}
      diagramId={diagram.id}
      tabs={tabs}
      noticeLabel="結線図の知らせ"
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
        </>
      }
    >
      {boxes.length === 0 ? (
        <p className="empty workspace-empty">
          {graph.items.length === 0 ? '実物を置いてください' : 'この図に載っている実物はありません。「足す」のタブから載せてください'}
        </p>
      ) : (
        <div ref={diagramBox} className="diagram-box" tabIndex={-1}>
          <Diagram
            boxes={boxes}
            lines={lines}
            stubs={stubs}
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
