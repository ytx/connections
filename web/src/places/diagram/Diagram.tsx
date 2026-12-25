import { Background, ConnectionMode, Controls, ReactFlow, type EdgeChangeset, type NodeChangeset, type XYPosition } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MouseEvent as ReactMouseEvent, type RefObject, type SetStateAction } from 'react'
import { kindLabel } from '../../definitions/format'
import CableEdge, { type LineEdgeType } from './CableEdge'
import ItemNode, { type ItemNodeType } from './ItemNode'
import { lineText } from './labels'
import type { End } from '../types'
import { ariaLabelConfig } from './a11y'
import { handleId, itemIdOfNode, nodeId, type Box, type Line, type Move, type Selection } from './model'
import type { Rect } from './placement'
import { useConnecting } from './useConnecting'
import { useSelectChanges } from './useSelectChanges'
import FitViewButton from './FitViewButton'
import { FIT_MAX_ZOOM, FIT_PADDING, MIN_ZOOM, useDiagramView, useRevealPlaced, type ShowRequest } from './useDiagramView'

// 図の外から読む、いまの見え方（実物を置く位置を決めるため）
export type DiagramView = {
  // 見えている範囲の中央（図の座標）
  center: () => XYPosition
  // 描いている箱の位置と大きさ（図の座標）
  rects: () => Rect[]
}

// 結線図（React Flow）。ページと一緒に、後から読み込む（routes.tsx の React.lazy）。
// 箱を動かす、箱や線を選ぶ、端子から端子へ引いてつなぐ（マウスで引く、または端子を順にタップ）
export type DiagramProps = {
  boxes: Box[]
  lines: Line[]
  // 箱を動かし終えたとき（指やマウスを離した、矢印キーで動かした）。位置は図の座標のまま（丸めない）。
  // 動いた箱だけが来る
  onMove: (moves: Move[]) => void
  // 選んでいるもの（ページが持つ）と、それを変える関数（いまの値から次の値を決める形で呼ぶ）
  selection: Selection | null
  onSelectionChange: Dispatch<SetStateAction<Selection | null>>
  // 端子から端子へ引いた（両端は、空いている別のポート）
  onConnect: (a: End, b: End) => void
  // false の間は、引けない（ダイアログを開いている、送っている最中）
  connectable: boolean
  viewRef: RefObject<DiagramView | null>
  // 置いたばかりの実物（見えている範囲の外なら、全体を収め直す）。箱を測ってから見せ、onRevealed を呼ぶ
  reveal: number | null
  onRevealed: () => void
  // 箱や線を押した・タップした（引かずに離した）とき。選んでいるものを押し直したときも来る。
  // 端子を押したとき（つなぐ操作）と、箱を引いて動かしたときは来ない
  onPick?: (selection: Selection) => void
  // 見せたい箱（実物の id。先頭を優先）。seq が変わるたびに、見えていなければ、倍率を変えずに見える位置へ動かす
  show?: ShowRequest | null
}

// 最初に箱だけで収めるときの余白。線とラベルも含めた収め直しは useDiagramView が行う
const fitViewOptions = { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM } as const

// 部品の外で決める（描くたびに作り直すと、React Flow が全部を描き直すため）
const nodeTypes = { item: ItemNode }
const edgeTypes = { line: CableEdge }

// 矢印キーで動かしたときは、続けて押す間をまとめてから保存する（ミリ秒）
const KEYBOARD_SAVE_DELAY = 500

// 箱 → React Flow の node。前の node があれば、選んでいる状態や測った大きさを引き継ぐ。
// つかんで動かしている最中の箱は、サーバの位置で上書きしない（指の下から飛ばないように）
function toNode(box: Box, prev: ItemNodeType | undefined): ItemNodeType {
  const ariaLabel = `${kindLabel(box.kind)}: ${box.title}`
  if (!prev) return { id: nodeId(box.itemId), type: 'item', position: { x: box.x, y: box.y }, data: { box }, ariaLabel }
  const position = prev.dragging ? prev.position : { x: box.x, y: box.y }
  return { ...prev, position, data: { box }, ariaLabel }
}

function syncNodes(current: ItemNodeType[], boxes: Box[]): ItemNodeType[] {
  const byId = new Map(current.map((n) => [n.id, n]))
  return boxes.map((b) => toNode(b, byId.get(nodeId(b.itemId))))
}

// 選んでいるものの、React Flow の node / edge の id
const selectedNodeId = (s: Selection | null) => (s?.type === 'item' ? nodeId(s.itemId) : null)
const selectedEdgeId = (s: Selection | null) => (s?.type === 'line' ? s.key : null)

export default function Diagram(props: DiagramProps) {
  const { boxes, lines, onMove, selection, onSelectionChange, onConnect, connectable, viewRef, reveal, onRevealed, onPick, show } = props
  const [nodes, setNodes] = useState<ItemNodeType[]>(() => syncNodes([], boxes))
  // 箱の内容（サーバの位置）が変わったら、node を合わせる（描く中で合わせる。effect を待つと、古い位置が一度描かれる）
  const [shownBoxes, setShownBoxes] = useState(boxes)
  if (shownBoxes !== boxes) {
    setShownBoxes(boxes)
    setNodes((current) => syncNodes(current, boxes))
  }

  const edges = useMemo<LineEdgeType[]>(
    () =>
      lines.map((line) => ({
        id: line.key,
        type: 'line',
        source: nodeId(line.from.item_id),
        sourceHandle: handleId(line.from.port_id),
        target: nodeId(line.to.item_id),
        targetHandle: handleId(line.to.port_id),
        data: { line },
        className: line.warning !== null || line.directionWarning ? 'line-edge line-edge-warning' : 'line-edge',
        ariaLabel: lineText(line, boxes),
        selected: line.key === selectedEdgeId(selection),
      })),
    [lines, boxes, selection],
  )
  // 箱の選ばれた状態は、ページの selection から決める（React Flow の中の選択の変化は、onSelectionChange で伝える）
  const shownNodes = useMemo(() => {
    const selectedId = selectedNodeId(selection)
    return nodes.map((n) => (n.selected === (n.id === selectedId) ? n : { ...n, selected: n.id === selectedId }))
  }, [nodes, selection])

  // 動き終えた位置（まだ onMove に渡していないもの）。node の id → 位置
  const pending = useRef(new Map<string, XYPosition>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onMoveRef = useRef(onMove)
  useEffect(() => {
    onMoveRef.current = onMove
  }, [onMove])

  const flush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    const moves: Move[] = []
    for (const [id, p] of pending.current) {
      const itemId = itemIdOfNode(id)
      if (itemId !== null) moves.push({ itemId, x: p.x, y: p.y })
    }
    pending.current.clear()
    if (moves.length > 0) onMoveRef.current(moves)
  }, [])

  // 離れるときに、まだ渡していない位置があれば渡す
  useEffect(() => flush, [flush])

  const selectChanges = useSelectChanges(onSelectionChange)

  // 位置の変化は、動かしている最中は dragging: true、動き終えると dragging: false で来る
  // （矢印キーで動かしたときも dragging: false）。動き終えた位置を覚えておき、まとめて onMove に渡す
  const onNodesChange = useCallback(
    (changes: NodeChangeset<ItemNodeType>) => {
      let moved = false
      for (const c of changes.getByType('position')) {
        if (c.dragging === false && c.position) {
          pending.current.set(c.id, c.position)
          moved = true
        }
      }
      setNodes((current) => changes.applyTo(current))
      selectChanges(changes.getByType('select'), (id) => {
        const itemId = itemIdOfNode(id)
        return itemId === null ? null : { type: 'item', itemId }
      })
      if (moved) {
        if (timer.current !== null) clearTimeout(timer.current)
        timer.current = setTimeout(flush, KEYBOARD_SAVE_DELAY)
      }
    },
    [flush, selectChanges],
  )
  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<LineEdgeType>) => selectChanges(changes.getByType('select'), (key) => ({ type: 'line', key })),
    [selectChanges],
  )

  const connect = useConnecting(boxes, onConnect)
  const view = useDiagramView<ItemNodeType, LineEdgeType>(viewRef, nodes.length > 0 && nodes.every((n) => n.measured), show ?? null)
  // 押した箱・線を伝える（端子を押したときは、つなぐ操作なので伝えない）
  const pick = useCallback(
    (e: ReactMouseEvent, s: Selection | null) => {
      if (s === null || (e.target instanceof Element && e.target.closest('.react-flow__handle'))) return
      onPick?.(s)
    },
    [onPick],
  )

  useRevealPlaced(view.reveal, nodes, reveal, onRevealed)

  return (
    <div
      ref={view.wrapper}
      className={connect.connecting ? 'diagram connecting' : 'diagram'}
      role="region"
      aria-label="結線図"
      data-fitted={view.fitted ? 'true' : undefined}
    >
      <ReactFlow<ItemNodeType, LineEdgeType>
        nodes={shownNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onInit={view.onInit}
        onMoveStart={view.onMoveStart}
        onNodeClick={(e, n) => {
          const itemId = itemIdOfNode(n.id)
          pick(e, itemId === null ? null : { type: 'item', itemId })
        }}
        onEdgeClick={(e, edge) => pick(e, { type: 'line', key: edge.id })}
        // 箱を引いて動かすだけでは、選ばない（選ぶと、狭い画面で、引いている途中に下のパネルが開くため）
        selectNodesOnDrag={false}
        onConnect={connect.onConnect}
        isValidConnection={connect.isValidConnection}
        onConnectStart={connect.start}
        onConnectEnd={connect.end}
        onClickConnectStart={connect.start}
        onClickConnectEnd={connect.end}
        // 指やマウスを離したら、待たずに渡す
        onNodeDragStop={flush}
        connectionMode={ConnectionMode.Loose}
        nodesConnectable={connectable}
        deleteKeyCode={null}
        ariaLabelConfig={ariaLabelConfig}
        // 選んだ線を、ほかの線やラベルより上に上げない（上げると、ラベルの字の上を線が横切る）
        elevateEdgesOnSelect={false}
        minZoom={MIN_ZOOM}
        fitView
        fitViewOptions={fitViewOptions}
      >
        <Background />
        {/* 右下に置く（左下は、左のパネルと、たたむボタンに近いため。設計書 5.12 の絵） */}
        <Controls position="bottom-right" showInteractive={false} showFitView={false}>
          <FitViewButton onClick={view.fit} />
        </Controls>
      </ReactFlow>
    </div>
  )
}
