import type { Connection, HandleType } from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { End } from '../types'
import { handleId, itemIdOfNode, nodeId, portIdOfHandle, type Box, type Line } from './model'

// 線の両端のどちらか（Line の from と to）
export type LineEnd = 'from' | 'to'

// 付け替えで掴んでいる線と、その端（動かす側）
type Grabbed = { line: Line; end: LineEnd }

// React Flow から来る結線の形（付け替えの間も、新しい線を引く間も同じ）。source が線の from、target が to の側
type Ends = { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }

const other = (end: LineEnd): LineEnd => (end === 'from' ? 'to' : 'from')

// node の id と端子の id から、結線の端を読む。形が違えば null
function endOf(node: string, handle: string | null | undefined): End | null {
  const item_id = itemIdOfNode(node)
  const port_id = portIdOfHandle(handle)
  return item_id === null || port_id === null ? null : { item_id, port_id }
}

// 動かす側の端（付け替えでは、React Flow は、残る側を元の端のまま、動かす側に放した端子を入れて渡す）
const movingOf = (c: Ends, end: LineEnd) => (end === 'from' ? endOf(c.source, c.sourceHandle) : endOf(c.target, c.targetHandle))

// 端子から端子へ引いてつなぐ（マウスで引く、または、端子を順にタップ）ための、React Flow に渡すもの。
// 選んでいる線の端を掴んで、別の端子へ挿し直す（付け替え）ためのものも、ここで持つ（onReplug に、線と、動かした端と、挿す先を渡す）
export function useConnecting(boxes: Box[], onConnect: (a: End, b: End) => void, onReplug?: (line: Line, end: LineEnd, to: End) => void) {
  // つなげる端子：空いている（結線が無い）、引き始めと別の端子。同じ実物の別のポートもよい（合う汎用のケーブルがあれば、サーバがはさむ。無ければ断られる）
  const freePorts = useMemo(() => {
    const free = new Set<string>()
    for (const b of boxes) for (const p of b.ports) if (p.connectionId === null) free.add(`${nodeId(b.itemId)}/${handleId(p.portId)}`)
    return free
  }, [boxes])
  const isFree = useCallback((e: End) => freePorts.has(`${nodeId(e.item_id)}/${handleId(e.port_id)}`), [freePorts])

  // 付け替えで掴んでいる線（React Flow は、掴んだ直後から isValidConnection を呼ぶので、描き直しを待たずに読める ref に置く）
  const grabbed = useRef<Grabbed | null>(null)
  // 図が外れるときは、掴んだまま残さない
  useEffect(
    () => () => {
      grabbed.current = null
    },
    [],
  )

  const isValidConnection = useCallback(
    (c: Ends) => {
      const g = grabbed.current
      if (g !== null) {
        // 付け替え：残る側は、この線がふさいでいる。動かす側が、元の端子か、空いている端子ならよい。
        // 直接の線では、残る側と同じ実物の端子へは挿せない（サーバも 422）。ケーブルの線は、残る側がケーブルなので当たらない
        const to = movingOf(c, g.end)
        if (to === null) return false
        const was = g.line[g.end]
        if (to.item_id === was.item_id && to.port_id === was.port_id) return true
        if (g.line.cableItemId === null && to.item_id === g.line[other(g.end)].item_id) return false
        return isFree(to)
      }
      return (
        !(c.source === c.target && c.sourceHandle === c.targetHandle) &&
        freePorts.has(`${c.source}/${c.sourceHandle ?? ''}`) &&
        freePorts.has(`${c.target}/${c.targetHandle ?? ''}`)
      )
    },
    [freePorts, isFree],
  )

  const onConnectRef = useRef(onConnect)
  const onReplugRef = useRef(onReplug)
  useEffect(() => {
    onConnectRef.current = onConnect
    onReplugRef.current = onReplug
  }, [onConnect, onReplug])
  // 端子の id（port-<id>）と node の id（item-<id>）から、結線の両端を読む
  const handleConnect = useCallback((c: Connection) => {
    const a = endOf(c.source, c.sourceHandle)
    const b = endOf(c.target, c.targetHandle)
    if (a === null || b === null) return
    onConnectRef.current(a, b)
  }, [])

  // 引いている途中（マウスで引く、または、1 つ目の端子をタップした後。線の端を掴んで動かしている途中も）。
  // つなげない端子を、見た目で分けるため（React Flow は、付け替えの間も onConnectStart と onConnectEnd を呼ぶ）
  const [connecting, setConnecting] = useState(false)
  const start = useCallback(() => setConnecting(true), [])
  const end = useCallback(() => setConnecting(false), [])

  // 線の端を掴んだ（React Flow の onReconnectStart。少し動かしてから来る）。handleType は、残る側の端子の種類：
  // from（source）の側の端を掴むと 'target'、to（target）の側の端を掴むと 'source'
  const reconnectStart = useCallback((_event: unknown, edge: { data?: { line: Line } }, handleType: HandleType) => {
    const line = edge.data?.line
    grabbed.current = line ? { line, end: handleType === 'target' ? 'from' : 'to' } : null
  }, [])
  // 掴んだ端を、つなげる端子の上で放した（onReconnect）。元の端子に戻したときは、何も送らない
  const reconnect = useCallback((_edge: unknown, c: Ends) => {
    const g = grabbed.current
    if (g === null) return
    const to = movingOf(c, g.end)
    const was = g.line[g.end]
    if (to === null || (to.item_id === was.item_id && to.port_id === was.port_id)) return
    onReplugRef.current?.(g.line, g.end, to)
  }, [])
  // 放し終えた（端子の無い所で放したときも来る）
  const reconnectEnd = useCallback(() => {
    grabbed.current = null
  }, [])

  return { isValidConnection, onConnect: handleConnect, connecting, start, end, reconnectStart, reconnect, reconnectEnd }
}
