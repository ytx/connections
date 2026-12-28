import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  useNodesStore,
  useReactFlow,
  useShallow,
  useViewportStore,
  type Edge,
  type EdgeProps,
  type NodesStore,
} from '@xyflow/react'
import { memo, use, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useReadOnly } from '../readOnly'
import { warningTexts } from './labels'
import type { Line } from './model'
import { useLane } from './laneStore'
import { LineShiftContext, type ShiftLine } from './lineShiftContext'
import {
  clampLane,
  corridor,
  handleSpot,
  HANDLE_SIZE,
  labelRect,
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
// handle：その線を選んでいる（縦の線分に、引っ張るハンドルを出す。指だけの端末でも）。
// locked：送っている最中（ハンドルは消さずに、動かせないだけにする。消すと焦点を失うため）
export type LineEdgeData = { line: Line; grab?: boolean; handle?: boolean; locked?: boolean }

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

// 線のずれの範囲（サーバと同じ）
const MAX_SHIFT = 2000
// キーボードで動かす量（Shift を押しながらは SMALL_STEP）と、続けて押す間をまとめてから保存するまで（ミリ秒）
const KEY_STEP = 8
const SMALL_STEP = 1
const KEY_SAVE_DELAY = 400
const clampShift = (v: number) => Math.min(MAX_SHIFT, Math.max(-MAX_SHIFT, Math.round(v))) || 0

// 線のずれの、手元の値（引っ張っている最中、キーボードで動かして保存を待つ間、保存が終わるまで）。
// 手元の値がある間は、graph を取り直しても、それで描く（指の下から戻らない）。保存が終わったら、手元の値を捨てて、
// graph の値（うまくいけば同じ値、失敗すれば、控えが戻した元の値）で描く
function useHeldShift(line: Line | undefined, save: ShiftLine | null) {
  const [held, setHeld] = useState<number | null>(null)
  // 引っ張っている最中か（その間、ハンドルの置き場所を、掴んだ所に止める）
  const [dragging, setDragging] = useState(false)
  const heldRef = useRef<number | null>(null)
  const lineRef = useRef(line)
  useEffect(() => {
    lineRef.current = line
  })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hold = useCallback((v: number | null) => {
    heldRef.current = v
    setHeld(v)
  }, [])
  const stopTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  // キーボードで動かして保存を待つ間に、graph の値が外から変わったら（「線の位置を戻す」、取り直しで届いた別の値）、
  // 待ちと手元の値を捨てる（待っていた値で、後から上書きしない）。引っ張っている最中は、待っていない（掴んだときに
  // 待ちを止める）ので、取り直しで手元の値は戻らない。保存を送った後に、控えが先に替わるのも、待ちが無いので捨てない
  const seenShift = useRef(line?.shift)
  useEffect(() => {
    const now = line?.shift
    if (now === seenShift.current) return
    seenShift.current = now
    if (timer.current === null) return
    stopTimer()
    hold(null)
  }, [line?.shift, hold])
  // 保存する（いまの線で。graph の値と同じなら、送らない）
  const commit = useCallback(
    (v: number) => {
      const l = lineRef.current
      if (!save || !l || v === l.shift) return hold(null)
      hold(v)
      void save(l, v).finally(() => {
        if (heldRef.current === v) hold(null)
      })
    },
    [save, hold],
  )
  // キーボード：手元の値を変え、少し後に保存する（続けて押した分は 1 回にまとめる）
  const nudge = useCallback(
    (v: number) => {
      hold(v)
      stopTimer()
      timer.current = setTimeout(() => {
        timer.current = null
        commit(v)
      }, KEY_SAVE_DELAY)
    },
    [hold, commit],
  )
  // 手元の値を捨てる（動かす前へ戻す。保存を待っていれば、送らない）
  const cancel = useCallback(() => {
    stopTimer()
    hold(null)
  }, [hold])
  // 外れるときに、保存を待っている値があれば送る
  const commitRef = useRef(commit)
  useEffect(() => {
    commitRef.current = commit
  })
  useEffect(
    () => () => {
      if (timer.current !== null && heldRef.current !== null) {
        clearTimeout(timer.current)
        commitRef.current(heldRef.current)
      }
    },
    [],
  )
  const pending = () => timer.current !== null
  // キーボードで動かして保存を待っている値を、待たずに送る（待っていなければ何もしない）
  const flush = useCallback(() => {
    if (timer.current === null) return
    clearTimeout(timer.current)
    timer.current = null
    if (heldRef.current !== null) commit(heldRef.current)
  }, [commit])
  return { held, heldRef, hold, commit, nudge, cancel, pending, stopTimer, flush, dragging, setDragging }
}

type HeldShift = ReturnType<typeof useHeldShift>

// 線のハンドル（選んでいる線の、縦の線分の上）。左右に引っ張るか、←・→（Shift を押しながらで 1 ずつ）、Home で 0。
// 引っ張っている最中の Esc で、動かす前へ戻す。図の座標で動かす（画面の px を、倍率で割る：screenToFlowPosition）。
// 当たりは、画面の上で 44 px の四角（見た目は小さな縦長のつまみ）。React Flow の箱の移動・図の移動は起こさない（nodrag nopan）
// scale は、ハンドルの大きさの倍率（図の倍率を打ち消して、画面の上で 44 px の当たりにする。1 / 図の倍率）
function LineHandle({ x, y, scale, value, shift, locked }: { x: number; y: number; scale: number; value: number; shift: HeldShift; locked: boolean }) {
  const { screenToFlowPosition } = useReactFlow()
  const drag = useRef<{ startX: number; base: number; pointerId: number } | null>(null)
  // 外れるとき（選ぶのをやめた、など）の片付け。引っ張っている途中なら、取り消す（離していないので、決めた位置ではない）。
  // キーボードで動かして保存を待っている値は、捨てずに、すぐ送る（押した分は、決めた位置）
  const shiftRef = useRef(shift)
  useEffect(() => {
    shiftRef.current = shift
  })
  useEffect(
    () => () => {
      const h = shiftRef.current
      if (drag.current) {
        drag.current = null
        h.setDragging(false)
        h.cancel()
      } else h.flush()
    },
    [],
  )
  const flowX = (e: PointerEvent) => screenToFlowPosition({ x: e.clientX, y: e.clientY }).x
  const end = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement
    if (drag.current && el.hasPointerCapture?.(drag.current.pointerId)) el.releasePointerCapture(drag.current.pointerId)
    drag.current = null
    shift.setDragging(false)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    let next: number | null = null
    const step = e.shiftKey ? SMALL_STEP : KEY_STEP
    if (e.key === 'ArrowRight') next = value + step
    else if (e.key === 'ArrowLeft') next = value - step
    else if (e.key === 'Home') next = 0
    else if (e.key === 'Escape' && (drag.current || shift.pending())) {
      drag.current = null
      shift.setDragging(false)
      shift.cancel()
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (next === null) return
    // 引っ張っている最中・送っている最中は、動かさない（矢印で、ページを動かさない）
    e.preventDefault()
    if (drag.current || locked) return
    e.stopPropagation()
    shift.nudge(clampShift(next))
  }
  return (
    <div
      role="slider"
      aria-label="線の位置"
      aria-valuenow={value}
      aria-valuemin={-MAX_SHIFT}
      aria-valuemax={MAX_SHIFT}
      aria-orientation="horizontal"
      aria-disabled={locked || undefined}
      tabIndex={0}
      className="line-handle nodrag nopan"
      style={{ transform: `translate(${x}px, ${y}px) scale(${scale}) translate(-50%, -50%)` }}
      onPointerDown={(e) => {
        if (e.button !== 0 || locked) return
        // 焦点は、ブラウザが移す（押した所に。キーボードの焦点の輪は出ない）
        // 捕まえられない（その指が、もう離れている）ときも、引っ張りは始める
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId)
        } catch {
          // 何もしない
        }
        // キーボードで動かして保存を待っている値は、ここから引き継ぐ（保存は、離したときに 1 回）
        shift.stopTimer()
        drag.current = { startX: flowX(e), base: value, pointerId: e.pointerId }
        shift.setDragging(true)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || e.pointerId !== d.pointerId) return
        shift.hold(clampShift(d.base + flowX(e) - d.startX))
      }}
      onPointerUp={(e) => {
        const d = drag.current
        if (!d || e.pointerId !== d.pointerId) return
        end(e)
        shift.commit(shift.heldRef.current ?? d.base)
      }}
      onPointerCancel={(e) => {
        if (!drag.current) return
        end(e)
        shift.cancel()
      }}
      onKeyDown={onKeyDown}
      // 図の空いた所を押したことにしない（線の選択をやめない）
      onClick={(e) => e.stopPropagation()}
    >
      <span className="line-handle-knob" aria-hidden="true" />
    </div>
  )
}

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
// 利用者が引っ張ったずれ（Line.shift）は、車線のずらす量に足す（車線に届け出るのは、ずらす前の縦の線分のまま）。
// 選んでいる線の両端には、掴んで挿し直す所の印（GrabMark）。縦の線分の上には、引っ張るハンドル（LineHandle）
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
  // 利用者が引っ張ったずれ（手元の値があれば、それ）。自動の車線は、横の線分が逆を向かない分までに抑えるが、
  // 利用者のずれは抑えない（利用者が決めた位置）
  const line = data?.line
  // 読み取り専用（readOnly.ts）では、保存の関数を持たない（ハンドルを描かない）。掴む所の印も描かない
  const readOnly = useReadOnly()
  const contextSave = use(LineShiftContext)
  const save = readOnly ? null : contextSave
  const held = useHeldShift(line, save)
  // 前に描いたハンドルの高さと大きさ（引っ張っている最中に止める・置けなくなったときに使う）。選ぶのをやめたら、忘れる
  const [kept, setKept] = useState<{ y: number; scale: number } | null>(null)
  const shift = held.held ?? line?.shift ?? 0
  const offset = clampLane(routed.route.points, lane) + shift
  const route = useMemo(() => shiftRoute(routed.route, offset), [routed, offset])
  const warnings = line ? warningTexts(line) : []
  const label = line?.label ?? ''
  const labeled = label !== '' || warnings.length > 0
  // ハンドル：選んでいる線で（指だけの端末でも）、縦の線分があり（箱の大きさが分かっている）、保存できるとき。
  // 掴む所の印の当たりと重ならない所。ラベルとも重ならない所を探し、無ければ、ラベルの上に重ねる（ハンドルが上に描かれる）
  const sourceGrab = grabCenter(sourceX, sourceY, sourcePosition)
  const targetGrab = grabCenter(targetX, targetY, targetPosition)
  // 図の倍率（ハンドルを出す線だけが読む。ほかの線は、拡大・縮小で描き直さない）
  const zoom = useViewportStore((s) => (data?.handle ? s.transform[2] : 1))
  let spot: { x: number; y: number; scale: number } | null = null
  const last = data?.handle ? kept : null
  if (data?.handle && vertical && save && line && held.dragging && last) {
    // 引っ張っている最中は、掴んだ所に止める（x だけ、ずれに合わせる。掴む所の印と重なっても、外さない）
    spot = { x: vertical.x + offset, y: last.y, scale: last.scale }
  } else if (data?.handle && vertical && save && line) {
    const v = { x: vertical.x + offset, y0: vertical.y0, y1: vertical.y1 }
    // 掴む所の印は、マウスなどがあるときだけ（grab）。無ければ、避けない
    const grabs = (data.grab ? [sourceGrab, targetGrab] : []).map((p) => ({ x: p.x - GRAB_RADIUS, y: p.y - GRAB_RADIUS, width: 2 * GRAB_RADIUS, height: 2 * GRAB_RADIUS }))
    // 当たりの大きさは、画面の 44 px を図の座標に直したもの。大きく縮小していて置けなければ、図の座標の 44（画面では小さく）で探す
    const screen = HANDLE_SIZE / zoom
    for (const size of zoom < 1 ? [screen, HANDLE_SIZE] : [screen]) {
      const at = (labeled ? handleSpot(v, [...grabs, labelRect(route)], size) : null) ?? handleSpot(v, grabs, size)
      if (at) {
        spot = { ...at, scale: size / HANDLE_SIZE }
        break
      }
    }
    // 動かした後に置ける所が無くなった（短い縦の線分を、端子の近くへ動かした）ときは、前の高さのまま出し続ける
    // （消すと、焦点を失う）。前が無ければ（はじめから置けない）、出さない
    if (!spot && last) spot = { x: v.x, y: Math.min(v.y1, Math.max(v.y0, last.y)), scale: last.scale }
  }
  // 描く中で覚え直す（値が同じなら、何もしない）
  if (!data?.handle) {
    if (kept !== null) setKept(null)
  } else if (spot && (kept === null || kept.y !== spot.y || kept.scale !== spot.scale)) {
    setKept({ y: spot.y, scale: spot.scale })
  }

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

  return (
    <>
      <BaseEdge id={id} path={path} />
      {data?.grab && !readOnly && (
        <>
          <GrabMark {...sourceGrab} />
          <GrabMark {...targetGrab} />
        </>
      )}
      {labeled && (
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
      {spot && (
        <EdgeLabelRenderer>
          <LineHandle x={spot.x} y={spot.y} scale={spot.scale} value={shift} shift={held} locked={data?.locked === true} />
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export default memo(CableEdge)
