import { Background, ConnectionMode, Controls, ReactFlow, type EdgeChangeset, type NodeChangeset, type XYPosition } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MouseEvent as ReactMouseEvent, type RefObject, type SetStateAction } from 'react'
import { kindLabel } from '../../definitions/format'
import CableEdge, { GRAB_RADIUS, type LineEdgeType } from './CableEdge'
import { GrabContext, grabKey } from './grabContext'
import { createLaneStore, LaneContext } from './laneStore'
import { LineShiftContext, type ShiftLine } from './lineShiftContext'
import ItemNode, { type ItemNodeType } from './ItemNode'
import { lineText } from './labels'
import type { End } from '../types'
import { ariaLabelConfig } from './a11y'
import { handleId, itemIdOfNode, nodeId, type Box, type Line, type Move, type Selection, type Stub } from './model'
import { StubContext } from './stubContext'
import type { Rect } from './placement'
import { useConnecting, type LineEnd } from './useConnecting'
import { useSelectChanges } from './useSelectChanges'
import FitViewButton from './FitViewButton'
import { useFinePointer } from '../workspace/media'
import { useReadOnly } from '../readOnly'
import { FIT_MAX_ZOOM, FIT_PADDING, MIN_ZOOM, useDiagramView, useRevealPlaced, type ShowRequest } from './useDiagramView'

// 図の外から読む、いまの見え方（実物を置く位置を決めるため）
export type DiagramView = {
  // 見えている範囲の中央（図の座標）
  center: () => XYPosition
  // 描いている箱の位置と大きさ（図の座標）
  rects: () => Rect[]
}

// 結線図（React Flow）。ページと一緒に、後から読み込む（routes.tsx の React.lazy）。
// 箱を動かす、箱や線を選ぶ、端子から端子へ引いてつなぐ（マウスで引く、または端子を順にタップ）、
// 選んでいる線の端を掴んで、別の端子へ挿し直す（マウスなどがあるときだけ、両端に掴む所が出る）、
// 選んでいる線の縦の線分を、ハンドルで左右へ引っ張る（指だけの端末でも。指で引ける）
export type DiagramProps = {
  boxes: Box[]
  lines: Line[]
  // 相手がこの図に無い線の印（箱の端子の横に出す。押すと、印を選ぶ）
  stubs: Stub[]
  // 箱を動かし終えたとき（指やマウスを離した、矢印キーで動かした）。位置は図の座標のまま（丸めない）。
  // 動いた箱だけが来る
  onMove: (moves: Move[]) => void
  // 選んでいるもの（ページが持つ）と、それを変える関数（いまの値から次の値を決める形で呼ぶ）
  selection: Selection | null
  onSelectionChange: Dispatch<SetStateAction<Selection | null>>
  // 端子から端子へ引いた（両端は、空いている別のポート）
  onConnect: (a: End, b: End) => void
  // 選んでいる線の端（end）を掴んで、別の端子（to）へ放した（元の端子へ戻したときは来ない）
  onReplug: (line: Line, end: LineEnd, to: End) => void
  // false の間は、引けない（送っている最中）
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
  // 線を引いている途中か（ここが書く。ページの Esc が、引いている途中に、選ぶのをやめないように）
  connectingRef?: RefObject<boolean>
  // 選んでいる線のハンドルで、線の縦の線分を動かした（離した、キーボードで動かして少し待った）。
  // 終わったら解決する Promise を返す（それまで、線は動かした位置のまま）。無ければ、ハンドルを出さない
  onShiftLine?: ShiftLine
}

// 最初に箱だけで収めるときの余白。線とラベルも含めた収め直しは useDiagramView が行う
const fitViewOptions = { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM } as const

// 部品の外で決める（描くたびに作り直すと、React Flow が全部を描き直すため）
const nodeTypes = { item: ItemNode }
const edgeTypes = { line: CableEdge }

// 矢印キーで動かしたときは、続けて押す間をまとめてから保存する（ミリ秒）
const KEYBOARD_SAVE_DELAY = 500

const NO_STUBS: Stub[] = []

// 箱 → React Flow の node。前の node があれば、選んでいる状態や測った大きさを引き継ぐ。
// つかんで動かしている最中の箱は、サーバの位置で上書きしない（指の下から飛ばないように）
function toNode(box: Box, stubs: Stub[], prev: ItemNodeType | undefined): ItemNodeType {
  const ariaLabel = `${kindLabel(box.kind)}: ${box.title}`
  const data = { box, stubs }
  if (!prev) return { id: nodeId(box.itemId), type: 'item', position: { x: box.x, y: box.y }, data, ariaLabel }
  const position = prev.dragging ? prev.position : { x: box.x, y: box.y }
  return { ...prev, position, data, ariaLabel }
}

function syncNodes(current: ItemNodeType[], boxes: Box[], stubs: Stub[]): ItemNodeType[] {
  const byId = new Map(current.map((n) => [n.id, n]))
  const stubsOf = new Map<number, Stub[]>()
  for (const s of stubs) stubsOf.set(s.itemId, [...(stubsOf.get(s.itemId) ?? []), s])
  return boxes.map((b) => toNode(b, stubsOf.get(b.itemId) ?? NO_STUBS, byId.get(nodeId(b.itemId))))
}

// 選んでいるものの、React Flow の node / edge の id
const selectedNodeId = (s: Selection | null) => (s?.type === 'item' ? nodeId(s.itemId) : null)
const selectedEdgeId = (s: Selection | null) => (s?.type === 'line' ? s.key : null)

export default function Diagram(props: DiagramProps) {
  const { boxes, lines, stubs, onMove, selection, onSelectionChange, onConnect, onReplug, connectable: canConnect, viewRef, reveal, onRevealed, onPick, show, connectingRef, onShiftLine } = props
  // 読み取り専用（readOnly.ts）：箱を動かせない、線を引けない・挿し直せない、線のハンドルを出さない、位置を渡さない。
  // 図を動かす・拡大する・全体を収める・選ぶは、できる
  const readOnly = useReadOnly()
  const connectable = canConnect && !readOnly
  const [nodes, setNodes] = useState<ItemNodeType[]>(() => syncNodes([], boxes, stubs))
  // 箱の内容（サーバの位置）や印が変わったら、node を合わせる（描く中で合わせる。effect を待つと、古い位置が一度描かれる）
  const [shown, setShown] = useState({ boxes, stubs })
  if (shown.boxes !== boxes || shown.stubs !== stubs) {
    setShown({ boxes, stubs })
    setNodes((current) => syncNodes(current, boxes, stubs))
  }

  // 掴んで挿し直せる線：選んでいる線だけ（送っている最中は無し）。React Flow は、線ごとに決めないと、どの線の端も掴めるので、
  // ほかの線は false にする。指だけの端末では、どの線も掴ませない（React Flow の掴む所は、マウスの操作しか受けない。
  // 設計書 9.1。そのときは、詳細の「挿し直す」を使う）
  const finePointer = useFinePointer()
  // 重なる線を左右へずらす車線（図ごとに 1 つ。線が届け出て、自分のずらす量を読む）
  const [laneStore] = useState(createLaneStore)
  const grabbing = connectable && finePointer ? selectedEdgeId(selection) : null
  const edges = useMemo<LineEdgeType[]>(
    () =>
      lines.map((line) => {
        const grab = line.key === grabbing
        return {
          id: line.key,
          type: 'line',
          source: nodeId(line.from.item_id),
          sourceHandle: handleId(line.from.port_id),
          target: nodeId(line.to.item_id),
          targetHandle: handleId(line.to.port_id),
          // ハンドル（線を引っ張る）は、選んでいれば、指だけの端末でも出す。送っている最中は、動かせないだけ
          data: { line, grab, handle: !readOnly && line.key === selectedEdgeId(selection), locked: !connectable },
          className: line.warning !== null || line.directionWarning !== null ? 'line-edge line-edge-warning' : 'line-edge',
          ariaLabel: lineText(line, boxes),
          selected: line.key === selectedEdgeId(selection),
          reconnectable: grab,
        }
      }),
    [lines, boxes, selection, grabbing, connectable, readOnly],
  )
  // 掴む所がある端子（選んでいる線の両端）
  const grabbed = useMemo<ReadonlySet<string>>(() => {
    const line = lines.find((l) => l.key === grabbing)
    return new Set(line ? [grabKey(line.from.item_id, line.from.port_id), grabKey(line.to.item_id, line.to.port_id)] : [])
  }, [lines, grabbing])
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
        if (!readOnly && c.dragging === false && c.position) {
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
    [flush, selectChanges, readOnly],
  )
  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<LineEdgeType>) => selectChanges(changes.getByType('select'), (key) => ({ type: 'line', key })),
    [selectChanges],
  )

  const connect = useConnecting(boxes, onConnect, onReplug)
  useEffect(() => {
    if (!connectingRef) return
    connectingRef.current = connect.connecting
    // 図が外れるとき（箱が 0 になった、など）は、引いている途中のまま残さない
    return () => {
      connectingRef.current = false
    }
  }, [connectingRef, connect.connecting])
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

  // 箱の中の印を押したとき：印を選ぶ（箱は選ばない。「詳細」に相手の名前と、載せる操作が出る）
  const stubContext = useMemo(
    () => ({
      pick: (key: string) => {
        onSelectionChange({ type: 'stub', key })
        onPick?.({ type: 'stub', key })
      },
      selected: selection?.type === 'stub' ? selection.key : null,
    }),
    [onSelectionChange, onPick, selection],
  )

  return (
    <div
      ref={view.wrapper}
      className={connect.connecting ? 'diagram connecting' : 'diagram'}
      role="region"
      aria-label="結線図"
      data-fitted={view.fitted ? 'true' : undefined}
      // 線を引いている途中の Esc は、図の外へ伝えない（ページの、選ぶのをやめる Esc を効かせない）。
      // React Flow にも渡さない（焦点のある、選ばれていない箱で Esc を押すと、React Flow は、その箱を選んでしまう。
      // 端子を押すと、焦点は、その端子の箱に移る）
      onKeyDownCapture={(e) => {
        if (e.key === 'Escape' && connect.connecting) e.stopPropagation()
      }}
    >
      <StubContext value={stubContext}>
      <GrabContext value={grabbed}>
      <LaneContext value={laneStore}>
      <LineShiftContext value={readOnly ? null : (onShiftLine ?? null)}>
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
        // 何も無い所を押したら、何を選んでいても、選ぶのをやめる（設計書 5.15。箱・線・相手の印のほか、
        // 箱の無い実物を選んでいて、図には何も選ばれていないときも。React Flow は、図の中で選ばれたものしか外さない）
        onPaneClick={() => onSelectionChange(null)}
        // 箱を引いて動かすだけでは、選ばない（選ぶと、狭い画面で、引いている途中に下のパネルが開くため）
        selectNodesOnDrag={false}
        onConnect={connect.onConnect}
        isValidConnection={connect.isValidConnection}
        onConnectStart={connect.start}
        onConnectEnd={connect.end}
        onClickConnectStart={connect.start}
        onClickConnectEnd={connect.end}
        // 線の端の付け替え（掴めるのは、選んでいる線だけ。edges の reconnectable）。引いている間の端子の見え方は、
        // 新しい線を引くときと同じ（React Flow は、付け替えの間も onConnectStart と onConnectEnd を呼ぶ）。
        // 掴む所の当たりは、端から外側へ、直径 44 px の丸（狭い画面でも掴める大きさ）
        onReconnect={connect.reconnect}
        onReconnectStart={connect.reconnectStart}
        onReconnectEnd={connect.reconnectEnd}
        reconnectRadius={GRAB_RADIUS}
        // 指やマウスを離したら、待たずに渡す
        onNodeDragStop={flush}
        connectionMode={ConnectionMode.Loose}
        nodesConnectable={connectable}
        nodesDraggable={!readOnly}
        edgesReconnectable={!readOnly}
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
      </LineShiftContext>
      </LaneContext>
      </GrabContext>
      </StubContext>
    </div>
  )
}
