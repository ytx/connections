import { BaseEdge, EdgeLabelRenderer, getStraightPath, useNodesStore, useShallow, type Edge, type EdgeProps, type NodesStore } from '@xyflow/react'
import { memo, useCallback, useState } from 'react'
import { planLinkLabel } from '../diagram/labels'
import { SHORT_TEXT } from './lengths'
import { labelSpot, type Rect } from './labelSpot'
import type { PlanLink } from './planModel'

export type PlanEdgeType = Edge<{ link: PlanLink }, 'planLine'>

// 箱の中心（図の座標）。[x, y] の数の並びで返し、useShallow で比べる（動いた箱の線だけを描き直す）
function centerOf(store: NodesStore, id: string): number[] {
  const n = store.nodeLookup.get(id)
  if (!n) return []
  const w = n.width ?? n.measured.width ?? 0
  const h = n.height ?? n.measured.height ?? 0
  return [n.internals.positionAbsolute.x + w / 2, n.internals.positionAbsolute.y + h / 2]
}

// 箱の名前が占める所の見込み（px）。実物の名前は箱の下（はみ出す）、家具の名前は家具の中ほど。
// 幅は字の数から多めに見込む（測ると、箱が動くたびに測り直すことになるため）
const NAME_HEIGHT = 22
const nameWidth = (text: string) => text.length * 14 + 10

// ラベルが重ならないようにする所（箱と名前）。[x, y, 幅, 高さ] を 4 個ずつ並べ、useShallow で比べる
function obstaclesOf(store: NodesStore): number[] {
  const out: number[] = []
  for (const n of store.nodeLookup.values()) {
    const w = n.width ?? n.measured.width ?? 0
    const h = n.height ?? n.measured.height ?? 0
    const { x, y } = n.internals.positionAbsolute
    if (n.type === 'planItem') {
      const title = (n.data as { placed: { title: string } }).placed.title
      const nw = nameWidth(title)
      out.push(x, y, w, h, x + w / 2 - nw / 2, y + h, nw, NAME_HEIGHT)
    } else if (n.type === 'furniture') {
      const name = (n.data as { furniture: { name: string } }).furniture.name
      const nw = Math.min(w, nameWidth(name))
      out.push(x + w / 2 - nw / 2, y + h / 2 - NAME_HEIGHT / 2, nw, NAME_HEIGHT)
    }
  }
  return out
}

// 配置図の線。両端の実物の中心を結ぶ直線。ケーブルの線には、中ほどにラベル「ケーブルの名前（長さ）／直線 距離」。
// 足りないかもしれない線は、赤い破線（CSS の .plan-edge-short）と「⚠ 足りないかもしれません」。
// ラベルは、箱や名前に重ならない、中ほどに近い所に置き（labelSpot）、それでも重なるときは箱より上に重ねる（箱に隠れない）。
// 押しても何も起きない（pointer-events: none）
function PlanEdge({ id, source, target, data }: EdgeProps<PlanEdgeType>) {
  const link = data?.link
  const hasLabel = !!link && link.label !== null
  const points = useNodesStore(useShallow((s: NodesStore) => [...centerOf(s, source), ...centerOf(s, target)]))
  const obstacleNumbers = useNodesStore(useShallow((s: NodesStore) => (hasLabel ? obstaclesOf(s) : [])))
  // ラベルの大きさ（図の座標。offsetWidth は図の拡大に左右されない）。測る前は、字の数からの見込み
  const text = link && link.label !== null ? planLinkLabel(link.label, link.distance_cm) : ''
  const short = link?.short ?? false
  const [size, setSize] = useState<{ width: number; height: number; text: string; short: boolean } | null>(null)
  // 描いたラベルを測る（ラベルは、図の中の別の場所に、後から描かれるので、描かれた時に測る）
  const measure = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el || el.offsetWidth === 0) return
      setSize((s) =>
        s && s.width === el.offsetWidth && s.height === el.offsetHeight && s.text === text && s.short === short
          ? s
          : { width: el.offsetWidth, height: el.offsetHeight, text, short },
      )
    },
    [text, short],
  )
  if (points.length < 4) return null
  const [path] = getStraightPath({ sourceX: points[0], sourceY: points[1], targetX: points[2], targetY: points[3] })
  const obstacles: Rect[] = []
  for (let i = 0; i + 4 <= obstacleNumbers.length; i += 4) {
    obstacles.push({ x: obstacleNumbers[i], y: obstacleNumbers[i + 1], width: obstacleNumbers[i + 2], height: obstacleNumbers[i + 3] })
  }
  const guess = { width: text.length * 12 + 14, height: short ? 40 : 22 }
  const spot = labelSpot({ x: points[0], y: points[1] }, { x: points[2], y: points[3] }, size && size.text === text && size.short === short ? size : guess, obstacles)
  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={0} />
      {link && hasLabel && (
        <EdgeLabelRenderer>
          <div
            ref={measure}
            className={link.short ? 'plan-label plan-label-short' : 'plan-label'}
            style={{ transform: `translate(-50%, -50%) translate(${spot.x}px, ${spot.y}px)` }}
          >
            <span>{text}</span>
            {link.short && (
              <span className="line-warning">
                <span aria-hidden="true">⚠ </span>
                {SHORT_TEXT}
              </span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export default memo(PlanEdge)
