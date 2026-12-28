import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  useNodesStore,
  useShallow,
  type Edge,
  type EdgeProps,
  type NodesStore,
} from '@xyflow/react'
import { memo, useMemo } from 'react'
import { warningTexts } from './labels'
import type { Line } from './model'
import { useLane } from './laneStore'
import {
  corridor,
  mainVertical,
  oppositeSideRoute,
  routeArea,
  sameSideRoute,
  shiftRoute,
  stepRoute,
  type LabelSide,
  type Point,
  type Rect,
  type Route,
  type Side,
} from './route'

// grab：選んでいる線で、両端を掴んで挿し直せる（両端に、掴む所の印を描く）
export type LineEdgeData = { line: Line; grab?: boolean }

// 線の端を掴む所の半径（React Flow の reconnectRadius。当たりは直径 44 px）。React Flow は、当たりの丸を、
// 端子から外側へ半径の分だけずらして置く（左の端子なら左へ）。見える印も、同じ中心に描く
export const GRAB_RADIUS = 22
const grabCenter = (x: number, y: number, side: Position) => ({ x: side === Position.Left ? x - GRAB_RADIUS : side === Position.Right ? x + GRAB_RADIUS : x, y })

// 掴む所の印。端子（白い丸と黒い縁、または黒い丸）と見分けられるよう、色に加えて形も変える：
// 選んだ線の色の、二重の丸（外の輪と、中の点）。押した知らせは受けない（当たりは React Flow の丸）
function GrabMark({ x, y }: { x: number; y: number }) {
  return (
    <g className="line-grab" aria-hidden="true">
      <circle className="line-grab-ring" cx={x} cy={y} r={8} />
      <circle className="line-grab-dot" cx={x} cy={y} r={3.5} />
    </g>
  )
}
export type LineEdgeType = Edge<LineEdgeData, 'line'>

// 箱の位置と大きさ（測る前は空の並び）。[x, y, 幅, 高さ] の数の並びで返す。
// 線ごとに、関わる箱だけの数の並びを作って useShallow で比べるので、関わらない箱が動いても、その線は描き直さない
function rectOf(store: NodesStore, id: string): number[] {
  const n = store.nodeLookup.get(id)
  const w = n?.measured.width
  const h = n?.measured.height
  if (!n || w === undefined || h === undefined) return []
  return [n.internals.positionAbsolute.x, n.internals.positionAbsolute.y, w, h]
}
const toRect = (v: number[]): Rect | null => (v.length === 4 ? { x: v[0], y: v[1], width: v[2], height: v[3] } : null)

// 同じ側の線の、両端の箱と、横の線分が通りうる範囲（corridor）に x が重なる、ほかの箱の数の並び。
// 先頭の 8 個が両端の箱、その後に 4 個ずつ、ほかの箱。範囲の外の箱は入れないので、遠くの箱が動いても描き直さない
function sameSideRects(store: NodesStore, side: Side, source: string, target: string): number[] {
  const ends = [...rectOf(store, source), ...rectOf(store, target)]
  const a = toRect(ends.slice(0, 4))
  const b = toRect(ends.slice(4, 8))
  if (!a || !b) return ends
  const { x0, x1 } = corridor(side, a, b)
  for (const n of store.nodeLookup.values()) {
    if (n.id === source || n.id === target) continue
    const w = n.measured.width
    const h = n.measured.height
    if (w === undefined || h === undefined) continue
    const { x, y } = n.internals.positionAbsolute
    if (x + w > x0 && x < x1) ends.push(x, y, w, h)
  }
  return ends
}

// 反対側の線の、両端の箱と、見る範囲（route.ts の routeArea。両端の箱と両端の点のまわり）に重なる、ほかの箱の数の並び
// （先頭の 8 個が両端の箱、その後に 4 個ずつ）。範囲の外の箱は道にもラベルにも関わらないので入れない。遠くの箱が動いても描き直さない
function oppositeRects(store: NodesStore, s: Point, t: Point, source: string, target: string): number[] {
  const out = [...rectOf(store, source), ...rectOf(store, target)]
  const a = toRect(out.slice(0, 4))
  const b = toRect(out.slice(4, 8))
  if (!a || !b) return out
  const area = routeArea(s, t, a, b)
  for (const n of store.nodeLookup.values()) {
    if (n.id === source || n.id === target) continue
    const w = n.measured.width
    const h = n.measured.height
    if (w === undefined || h === undefined) continue
    const { x, y } = n.internals.positionAbsolute
    if (x < area.x + area.width && x + w > area.x && y < area.y + area.height && y + h > area.y) out.push(x, y, w, h)
  }
  return out
}

// ラベルを、点のどちら側に置くか（route.ts の labelRect と同じ置き方）
const LABEL_TRANSFORM: Record<LabelSide, string> = {
  right: 'translate(0, -50%)',
  left: 'translate(-100%, -50%)',
  above: 'translate(-50%, -100%)',
  below: 'translate(-50%, 0)',
  center: 'translate(-50%, -50%)',
}

// 図の線（直接の結線と、2 ポートのケーブルの線）。ケーブルの線には、ラベル（題名と長さ）。
// 警告のある線は、色に加えて、線の形（破線。CSS の .line-edge-warning）と、「⚠」と文で示す。
// 両端が同じ側の端子（右と右、左と左）の線は、箱の外側を回る通り道で描き（route.ts）、ラベルは通り道の外側に置く。
// 通り道の横の線分は、両端以外の箱の内側の高さも通らない（その箱の端子につながって見えないように）。
// 両端が反対側の線は、1 度だけ折れる線（stepRoute）で描く。それが箱を通るときは、箱の外を回る折れ線で描き、ラベルは箱と重ならない所に置く（route.ts）。
// 線は全部、角を弧で丸めた、縦と横の線分。
// 同じ所で重なる縦の線分は、線ごとに左右へ少しずつずらす（route.ts の lanes。laneStore で図の中の線をまとめる）。
// 選んでいる線の両端には、掴んで挿し直す所の印（GrabMark）
function CableEdge(props: EdgeProps<LineEdgeType>) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props
  const sameSide = sourcePosition === targetPosition
  const side: Side = sourcePosition === Position.Left ? 'left' : 'right'
  const rects = useNodesStore(
    useShallow((store: NodesStore) =>
      sameSide
        ? sameSideRects(store, side, source, target)
        : oppositeRects(store, { x: sourceX, y: sourceY }, { x: targetX, y: targetY }, source, target),
    ),
  )
  // 通り道は、両端の位置と、関わる箱（rects。useShallow で、数が同じなら同じ並び）が変わらないかぎり、求め直さない。
  // measured は、両端の箱の大きさが分かっているか（分からない間は、仮に stepRoute で描き、車線には届け出ない）
  const routed = useMemo((): { route: Route; same: boolean; measured: boolean } => {
    const s = { x: sourceX, y: sourceY }
    const t = { x: targetX, y: targetY }
    const a = toRect(rects.slice(0, 4))
    const b = toRect(rects.slice(4, 8))
    if (!a || !b) return { route: stepRoute(s, t), same: false, measured: false }
    const obstacles: Rect[] = []
    for (let i = 8; i + 4 <= rects.length; i += 4) obstacles.push(toRect(rects.slice(i, i + 4))!)
    return sameSide
      ? { route: sameSideRoute(s, t, side, a, b, obstacles), same: true, measured: true }
      : { route: oppositeSideRoute(s, t, a, b, obstacles) ?? stepRoute(s, t), same: false, measured: true }
  }, [rects, sameSide, side, sourceX, sourceY, targetX, targetY])
  // 重なる線は、左右へずらす（laneStore）。届け出るのは、ずらす前の縦の線分
  const vertical = useMemo(() => (routed.measured ? mainVertical(routed.route.points) : null), [routed])
  const lane = useLane(id, vertical)
  const route = useMemo(() => shiftRoute(routed.route, lane), [routed, lane])

  const path = route.path
  let labelX = route.labelX
  const labelY = route.labelY
  let labelTransform: string
  if (routed.same) {
    labelX += side === 'right' ? 6 : -6
    labelTransform = LABEL_TRANSFORM[side]
  } else {
    labelTransform = LABEL_TRANSFORM[route.labelSide]
  }

  const line = data?.line
  const warnings = line ? warningTexts(line) : []
  const label = line?.label ?? ''
  return (
    <>
      <BaseEdge id={id} path={path} />
      {data?.grab && (
        <>
          <GrabMark {...grabCenter(sourceX, sourceY, sourcePosition)} />
          <GrabMark {...grabCenter(targetX, targetY, targetPosition)} />
        </>
      )}
      {(label !== '' || warnings.length > 0) && (
        <EdgeLabelRenderer>
          <div
            className={warnings.length > 0 ? 'line-label line-label-warning nodrag nopan' : 'line-label nodrag nopan'}
            style={{ transform: `${labelTransform} translate(${labelX}px, ${labelY}px)` }}
          >
            {label !== '' && <span>{label}</span>}
            {warnings.map((text) => (
              <span key={text} className="line-warning">
                <span aria-hidden="true">⚠ </span>
                {text}
              </span>
            ))}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export default memo(CableEdge)
