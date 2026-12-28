import {
  Background,
  ConnectionMode,
  Controls,
  Position,
  ReactFlow,
  type CoordinateExtent,
  type NodeChangeset,
  type ReactFlowInstance,
  type XYPosition,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ariaLabelConfig } from '../diagram/a11y'
import FitViewButton from '../diagram/FitViewButton'
import { useReadOnly } from '../readOnly'
import { useShowNodes, type ShowRequest } from '../workspace/useShowNodes'
import FurnitureNode, { type FurnitureNodeType } from './FurnitureNode'
import PlanEdge, { type PlanEdgeType } from './PlanEdge'
import PlanItemNode, { CENTER_HANDLE, type PlanItemNodeType } from './PlanItemNode'
import {
  carried,
  furnitureCm,
  furnitureNodePosition,
  itemCenterCm,
  itemNodePosition,
  toPx,
  type PlacedItem,
  type Plan as PlanData,
} from './planModel'
import RoomNode, { type RoomNodeType } from './RoomNode'
import type { PlanMove } from './usePlanSave'
import type { Furniture } from '../types'

type PlanNode = RoomNodeType | FurnitureNodeType | PlanItemNodeType

// 図で選んでいるもの（Task 8 の、選んだときのパネルが使う）
export type PlanSelection = { type: 'furniture'; id: number } | { type: 'item'; id: number }

export type PlanProps = {
  plan: PlanData
  // 動かし終えたとき（指やマウスを離した、矢印キーで動かして 500 ms たった）。利用者が動かした家具と実物だけ（cm の整数）。
  // 家具に乗っていて一緒に動いた実物は入らない（保存する側が、動かす前の位置から足す）。
  // 送らなかったとき（位置が変わらない）は false を返す。図は、箱を plan の位置に戻す
  onMove: (moves: PlanMove[]) => boolean | void
  // 選んだもの（無ければ null）が変わったとき
  onSelectionChange?: (selection: PlanSelection | null) => void
  // 渡すと、箱の選ばれた状態を、これに合わせる（図の外で選ぶのをやめたとき、選んだものが消えたとき）
  selection?: PlanSelection | null
  // 箱を押した・タップしたとき（引かずに離した）。引いて動かしただけでは、選ばれず、来ない
  onPick?: (selection: PlanSelection) => void
  // 選んでいるケーブルの線（PlanLink の key）。その線に印（色と太さ）。無ければ null
  selectedLinkKey?: string | null
  // 見せたい箱（見えていなければ、倍率を変えずに、見える位置へ動かす。workspace/useShowNodes）
  show?: ShowRequest<PlanSelection> | null
  // 渡すと、まだ onMove に渡していない動き（矢印キーで動かして 500 ms たつ前）を、すぐ渡す関数を置く
  // （家具を回す前に、動かした分を先に送るため。usePlanSave の flushRef）
  flushRef?: RefObject<(() => void) | null>
}

const nodeTypes = { room: RoomNode, furniture: FurnitureNode, planItem: PlanItemNode }
const edgeTypes = { planLine: PlanEdge }

// 拡大の上限（4 倍）と、縮める下限（50 m の部屋が、幅 390 の画面に収まるまで）
export const PLAN_MAX_ZOOM = 4
const PLAN_MIN_ZOOM = 0.02
// 全体を収めるときの余白。箱の下にはみ出す名前も入るように、結線図より広く取る
const fitViewOptions = { padding: '40px', maxZoom: PLAN_MAX_ZOOM } as const
// 方眼の点の間隔（50 cm。部屋の左上が原点なので、点は部屋の角にそろう）
const GRID_PX = toPx(50)
// 矢印キーで動かしたときは、続けて押す間をまとめてから渡す（ミリ秒）
const KEYBOARD_SAVE_DELAY = 500

// 重なりの順。部屋の枠 < 家具 < 線 < 実物（線のラベルは CSS で、どれよりも上）
const Z = { room: 0, furniture: 1, line: 2, item: 3 } as const

const planAriaLabelConfig = {
  ...ariaLabelConfig,
  'node.a11yDescription.ariaLiveMessage': () => '箱を動かしました。位置は、図の下の一覧にあります',
}

const furnitureNodeId = (id: number) => `furniture-${id}`
const itemNodeId = (id: number) => `item-${id}`
const nodeIdOf = (s: PlanSelection) => (s.type === 'furniture' ? furnitureNodeId(s.id) : itemNodeId(s.id))
function selectionOf(nodeId: string): PlanSelection | null {
  const m = /^(furniture|item)-([1-9]\d*)$/.exec(nodeId)
  if (!m) return null
  return m[1] === 'furniture' ? { type: 'furniture', id: Number(m[2]) } : { type: 'item', id: Number(m[2]) }
}

function toNodes(plan: PlanData): PlanNode[] {
  const W = toPx(plan.room.width_cm)
  const D = toPx(plan.room.depth_cm)
  const room: RoomNodeType = {
    id: 'room',
    type: 'room',
    position: { x: 0, y: 0 },
    width: W,
    height: D,
    data: { room: plan.room },
    draggable: false,
    selectable: false,
    focusable: false,
    zIndex: Z.room,
  }
  // 家具は長方形の全体が、部屋の中
  // 重なった家具は、小さいほうを後に描く（上に見える。「乗っている」の決まり（面積の小さいほう）と同じ向き）
  const byArea = [...plan.furniture].sort((a, b) => b.width_cm * b.depth_cm - a.width_cm * a.depth_cm || a.id - b.id)
  const furniture = byArea.map(
    (f): FurnitureNodeType => ({
      id: furnitureNodeId(f.id),
      type: 'furniture',
      position: furnitureNodePosition(f),
      width: toPx(f.width_cm),
      height: toPx(f.depth_cm),
      data: { furniture: f, dim: plan.only !== null },
      extent: [
        [0, 0],
        [W, D],
      ],
      zIndex: Z.furniture,
      ariaLabel: `家具: ${f.name}`,
    }),
  )
  // 実物は中心が、部屋の中（箱の半分まで、はみ出せる）
  const items = plan.placed.map((p): PlanItemNodeType => {
    const w = toPx(p.footprint.width_cm)
    const h = toPx(p.footprint.depth_cm)
    const extent: CoordinateExtent = [
      [-w / 2, -h / 2],
      [W + w / 2, D + h / 2],
    ]
    return {
      id: itemNodeId(p.item.id),
      type: 'planItem',
      position: itemNodePosition(p.item.plan_x_cm ?? 0, p.item.plan_y_cm ?? 0, p.footprint),
      width: w,
      height: h,
      data: { placed: p },
      extent,
      zIndex: Z.item,
      ariaLabel: `実物: ${p.title}`,
      // 線の端。測る前（と、jsdom）でも線を描けるように、中心の位置を渡しておく
      handles: [{ id: CENTER_HANDLE, type: 'source', position: Position.Top, x: w / 2, y: h / 2, width: 1, height: 1 }],
    }
  })
  return [room, ...furniture, ...items]
}

// 新しい内容に合わせる。選んでいる状態は引き継ぐ。つかんで動かしている最中の箱は、位置を上書きしない
function syncNodes(current: PlanNode[], plan: PlanData): PlanNode[] {
  const byId = new Map(current.map((n) => [n.id, n]))
  return toNodes(plan).map((n) => {
    const prev = byId.get(n.id)
    if (!prev) return n
    return { ...n, selected: prev.selected, dragging: prev.dragging, position: prev.dragging ? prev.position : n.position } as PlanNode
  })
}

// いまの node の位置から、家具と実物の位置（cm）を読む（「乗っている」の判断に使う）
function furnitureAt(n: FurnitureNodeType): Furniture {
  return { ...n.data.furniture, ...furnitureCm(n.position) }
}
function itemAt(n: PlanItemNodeType): PlacedItem['item'] {
  const c = itemCenterCm(n.position, n.data.placed.footprint)
  return { ...n.data.placed.item, plan_x_cm: c.x_cm, plan_y_cm: c.y_cm }
}

// 配置図（React Flow）。ページと一緒に、後から読み込む。部屋を上から見た図に、家具と実物を cm の 2 倍の px で描く。
// 家具と実物は、部屋の中だけを動く（node の extent）。家具を動かすと、乗っている実物も同じだけ動いて見える
// （「乗っている」は、動かし始めた時点の位置で決める。React Flow の親子（parentId）は使わない。乗っているかは
// 位置で決まり、動かすたびに変わるうえ、親子にすると実物の動ける範囲が家具の中に限られるため）。
// 線は、つなげない・選べない・Tab で止まらない（一覧や「つながり」でケーブルを選ぶと、その線に印が付く）。
// 読み取り専用（readOnly.ts）のときは、家具と実物を動かせず（引いても、矢印キーでも）、位置を onMove に渡さない。
// 選ぶ・図を動かす・拡大する・全体を収めるは、できる
export default function Plan({ plan, onMove, onSelectionChange, selection, onPick, selectedLinkKey = null, show = null, flushRef }: PlanProps) {
  const readOnly = useReadOnly()
  const [nodes, setNodes] = useState<PlanNode[]>(() => toNodes(plan))
  const [shownPlan, setShownPlan] = useState(plan)
  if (shownPlan !== plan) {
    setShownPlan(plan)
    setNodes((current) => syncNodes(current, plan))
  }

  const edges = useMemo<PlanEdgeType[]>(
    () =>
      plan.links.map((link) => ({
        id: link.key,
        type: 'planLine',
        source: itemNodeId(link.fromItemId),
        sourceHandle: CENTER_HANDLE,
        target: itemNodeId(link.toItemId),
        targetHandle: CENTER_HANDLE,
        data: { link },
        className: ['plan-edge', link.short && 'plan-edge-short', link.key === selectedLinkKey && 'is-selected'].filter(Boolean).join(' '),
        selectable: false,
        focusable: false,
        zIndex: Z.line,
      })),
    [plan.links, selectedLinkKey],
  )

  // 動き終えた位置（まだ onMove に渡していないもの）と、動かしている家具に乗っている実物（家具の node の id → 実物の node の id）
  const pending = useRef(new Map<string, XYPosition>())
  const riders = useRef(new Map<string, string[]>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nodesRef = useRef(nodes)
  useEffect(() => {
    nodesRef.current = nodes
  }, [nodes])
  const planRef = useRef(plan)
  useEffect(() => {
    planRef.current = plan
  }, [plan])
  const onMoveRef = useRef(onMove)
  useEffect(() => {
    onMoveRef.current = onMove
  }, [onMove])
  const selected = useRef<string | null>(null)
  const onSelectRef = useRef(onSelectionChange)
  useEffect(() => {
    onSelectRef.current = onSelectionChange
  }, [onSelectionChange])
  // 空いた所（部屋の外の地、部屋の床）を押した：選ぶのをやめる（設計書 5.15）
  const deselect = useCallback(() => {
    selected.current = null
    onSelectRef.current?.(null)
  }, [])
  // 外から選択を渡されたら、箱の選ばれた状態を、それに合わせる（React Flow の中の選択の変化は、onSelectionChange で伝える）
  const controlledId = selection === undefined ? undefined : selection === null ? null : nodeIdOf(selection)
  useEffect(() => {
    if (controlledId !== undefined) selected.current = controlledId
  }, [controlledId])
  const shownNodes = useMemo(
    () =>
      controlledId === undefined
        ? nodes
        : nodes.map((n) => (Boolean(n.selected) === (n.id === controlledId) ? n : ({ ...n, selected: n.id === controlledId } as PlanNode))),
    [nodes, controlledId],
  )

  const flush = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    riders.current.clear()
    const byId = new Map(nodesRef.current.map((n) => [n.id, n]))
    const moves: PlanMove[] = []
    for (const [id, p] of pending.current) {
      const n = byId.get(id)
      if (n?.type === 'furniture') moves.push({ type: 'furniture', id: n.data.furniture.id, ...furnitureCm(p) })
      if (n?.type === 'planItem') moves.push({ type: 'item', id: n.data.placed.item.id, ...itemCenterCm(p, n.data.placed.footprint) })
    }
    pending.current.clear()
    if (moves.length === 0) return
    // 送らなかった（cm に丸めると、どれも元の位置と同じ）ときは、箱を graph の位置に戻す
    // （送ったときは、保存の側が graph を先に書き換えるので、その内容で合わせ直される）
    if (onMoveRef.current(moves) === false) setNodes((current) => syncNodes(current, planRef.current))
  }, [])

  useEffect(() => flush, [flush])
  useEffect(() => {
    if (!flushRef) return
    flushRef.current = flush
    return () => {
      if (flushRef.current === flush) flushRef.current = null
    }
  }, [flushRef, flush])

  const onNodesChange = useCallback(
    (changes: NodeChangeset<PlanNode>) => {
      // 読み取り専用では、位置の変化を受け取らない（箱は動かず、渡す動きも残らない）
      const positions = readOnly ? [] : changes.getByType('position')
      let moved = false
      for (const c of positions) {
        if (c.dragging === false && c.position) {
          pending.current.set(c.id, c.position)
          moved = true
        }
      }
      // 乗っている実物は、この動きの最初の変化のときに、いま描いている位置（nodesRef）で決め、動き終える（flush）まで変えない。
      // 状態を更新する関数の外で決める（更新の関数は、flush の後に動くことがあるため）
      const moving = new Set(positions.map((c) => c.id))
      for (const c of positions) {
        if (riders.current.has(c.id)) continue
        const current = nodesRef.current
        const f = current.find((n): n is FurnitureNodeType => n.id === c.id && n.type === 'furniture')
        if (!f) continue
        const all = current.filter((n): n is FurnitureNodeType => n.type === 'furniture').map(furnitureAt)
        const items = current.filter((n): n is PlanItemNodeType => n.type === 'planItem')
        const on = new Set(carried(furnitureAt(f), items.map(itemAt), all).map((i) => i.id))
        riders.current.set(
          c.id,
          items.filter((n) => on.has(n.data.placed.item.id)).map((n) => n.id),
        )
      }
      const ridersNow = new Map(riders.current)
      setNodes((current) => {
        const next = changes.applyTo(current)
        const shifts = new Map<string, XYPosition>()
        for (const c of positions) {
          const before = current.find((n) => n.id === c.id)
          const after = next.find((n) => n.id === c.id)
          if (before?.type !== 'furniture' || after?.type !== 'furniture') continue
          const dx = after.position.x - before.position.x
          const dy = after.position.y - before.position.y
          if (dx === 0 && dy === 0) continue
          for (const id of ridersNow.get(c.id) ?? []) if (!moving.has(id)) shifts.set(id, { x: dx, y: dy })
        }
        if (shifts.size === 0) return next
        return next.map((n) => {
          const d = shifts.get(n.id)
          return d ? ({ ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } } as PlanNode) : n
        })
      })
      // 選んだもの。選ばれたものがあれば、それ。選ばれていたものが外れただけなら、なし
      const selects = changes.getByType('select')
      const picked = selects.filter((c) => c.selected).at(-1)
      const next = picked ? picked.id : selects.some((c) => !c.selected && c.id === selected.current) ? null : selected.current
      if (next !== selected.current) {
        selected.current = next
        onSelectRef.current?.(next === null ? null : selectionOf(next))
      }
      if (moved) {
        if (timer.current !== null) clearTimeout(timer.current)
        timer.current = setTimeout(flush, KEYBOARD_SAVE_DELAY)
      }
    },
    [flush, readOnly],
  )

  const instance = useRef<ReactFlowInstance<PlanNode, PlanEdgeType> | null>(null)
  // 最初の収めが済んだら、図の枠に data-fitted を付ける（e2e が、収める前の位置を測らないように待つ印）。
  // fitView は、箱を測り終えるまで待ってから収め、済んだら解決する
  const [fitted, setFitted] = useState(false)
  const onInit = useCallback((i: ReactFlowInstance<PlanNode, PlanEdgeType>) => {
    instance.current = i
    void i.fitView(fitViewOptions).then(() => setFitted(true))
  }, [])
  const fit = useCallback(() => void instance.current?.fitView(fitViewOptions), [])

  // 部屋の大きさが変わったら（名前と大きさを変えて保存した）、全体を収め直す。
  // 図の中の箱の一覧（React Flow の store）が新しい内容になってから収める
  const roomSize = `${plan.room.width_cm}x${plan.room.depth_cm}`
  const shownSize = useRef(roomSize)
  useEffect(() => {
    if (shownSize.current === roomSize) return
    shownSize.current = roomSize
    const frame = requestAnimationFrame(fit)
    return () => cancelAnimationFrame(frame)
  }, [roomSize, fit])

  // 選んだ箱を、図の枠の中に見せる（結線図と同じ。workspace/useShowNodes）
  const wrapper = useRef<HTMLDivElement>(null)
  const nodeRequest = useMemo(() => (show ? { ids: show.ids.map(nodeIdOf), seq: show.seq } : null), [show])
  const view = useShowNodes(wrapper, instance, nodeRequest)

  return (
    <div ref={wrapper} className="plan" role="region" aria-label="配置図" data-fitted={fitted ? 'true' : undefined}>
      <ReactFlow<PlanNode, PlanEdgeType>
        nodes={shownNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onInit={onInit}
        onMoveStart={view.onMoveStart}
        onNodeClick={(_e, n) => {
          const s = selectionOf(n.id)
          if (s) onPick?.(s)
          // 部屋の床（枠）を押したら、空いた所と同じ
          else deselect()
        }}
        // 何も無い所を押したら、何を選んでいても、選ぶのをやめる（部屋に無い実物・ケーブルを選んでいて、図には何も選ばれていないときも）
        onPaneClick={deselect}
        // 箱を引いて動かすだけでは、選ばない（選ぶと、狭い画面で、引いている途中に下のパネルが開くため）
        selectNodesOnDrag={false}
        // つかむ前に、まだ渡していない動き（矢印キー）を渡す。指やマウスを離したら、待たずに渡す
        onNodeDragStart={flush}
        onNodeDragStop={flush}
        connectionMode={ConnectionMode.Loose}
        nodesDraggable={!readOnly}
        nodesConnectable={false}
        edgesFocusable={false}
        edgesReconnectable={false}
        elementsSelectable
        // 一度に動かすのは 1 つだけ（いくつも選ぶ操作を使わない）
        multiSelectionKeyCode={null}
        selectionKeyCode={null}
        deleteKeyCode={null}
        // 選んだ家具を、実物より上に上げない（上げると、乗っている実物が家具の下に隠れる）
        elevateNodesOnSelect={false}
        // 選んだ実物の線を、実物の箱より上に上げない（上げると、選んだ箱の上を線が横切る）
        elevateEdgesOnSelect={false}
        ariaLabelConfig={planAriaLabelConfig}
        minZoom={PLAN_MIN_ZOOM}
        maxZoom={PLAN_MAX_ZOOM}
      >
        <Background gap={GRID_PX} />
        <Controls position="bottom-right" showInteractive={false} showFitView={false}>
          <FitViewButton onClick={fit} />
        </Controls>
      </ReactFlow>
    </div>
  )
}
