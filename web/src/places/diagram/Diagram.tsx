import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  type AriaLabelConfig,
  type NodeChangeset,
  type XYPosition,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { kindLabel } from '../../definitions/format'
import CableEdge, { type LineEdgeType } from './CableEdge'
import ItemNode, { type ItemNodeType } from './ItemNode'
import { lineText } from './labels'
import { handleId, itemIdOfNode, nodeId, type Box, type Line, type Move } from './model'

// 結線図（React Flow）。後から読み込む（DiagramPage の React.lazy）。
// いまは、箱を動かすことだけができる。次の Task が、選ぶ・つなぐ・外す・置く、の props を足す
export type DiagramProps = {
  boxes: Box[]
  lines: Line[]
  // 箱を動かし終えたとき（指やマウスを離した、矢印キーで動かした）。位置は図の座標のまま（丸めない）。
  // 動いた箱だけが来る
  onMove: (moves: Move[]) => void
}

// 部品の外で決める（描くたびに作り直すと、React Flow が全部を描き直すため）
const nodeTypes = { item: ItemNode }
const edgeTypes = { line: CableEdge }

// 矢印キーで動かしたときは、続けて押す間をまとめてから保存する（ミリ秒）
const KEYBOARD_SAVE_DELAY = 500

const ariaLabelConfig: Partial<AriaLabelConfig> = {
  'node.a11yDescription.default': 'Enter かスペースで箱を選ぶと、矢印キーで動かせます。Esc で選ぶのをやめます。',
  'node.a11yDescription.keyboardDisabled': 'Enter かスペースで箱を選びます。Esc で選ぶのをやめます。',
  'node.a11yDescription.ariaLiveMessage': ({ x, y }) => `箱を動かしました。位置は x ${x}、y ${y}`,
  'edge.a11yDescription.default': 'Enter かスペースで線を選びます。Esc で選ぶのをやめます。',
  'controls.ariaLabel': '図の操作',
  'controls.zoomIn.ariaLabel': '拡大',
  'controls.zoomOut.ariaLabel': '縮小',
  'controls.fitView.ariaLabel': '全体を収める',
  'controls.interactive.ariaLabel': '操作の切り替え',
  'minimap.ariaLabel': '縮小図',
  'handle.ariaLabel': '端子',
}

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

export default function Diagram({ boxes, lines, onMove }: DiagramProps) {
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
      })),
    [lines, boxes],
  )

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
      if (moved) {
        if (timer.current !== null) clearTimeout(timer.current)
        timer.current = setTimeout(flush, KEYBOARD_SAVE_DELAY)
      }
    },
    [flush],
  )

  return (
    <div className="diagram" role="region" aria-label="結線図">
      <ReactFlow<ItemNodeType, LineEdgeType>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        // 指やマウスを離したら、待たずに渡す
        onNodeDragStop={flush}
        connectionMode={ConnectionMode.Loose}
        nodesConnectable={false}
        deleteKeyCode={null}
        ariaLabelConfig={ariaLabelConfig}
        minZoom={0.2}
        fitView
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}
