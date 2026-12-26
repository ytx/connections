import type { Connection } from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { End } from '../types'
import { handleId, itemIdOfNode, nodeId, portIdOfHandle, type Box } from './model'

// 端子から端子へ引いてつなぐ（マウスで引く、または、端子を順にタップ）ための、React Flow に渡すもの
export function useConnecting(boxes: Box[], onConnect: (a: End, b: End) => void) {
  // つなげる端子：空いている（結線が無い）、引き始めと別の端子。同じ実物の別のポートもよい（合う汎用のケーブルがあれば、サーバがはさむ。無ければ断られる）
  const freePorts = useMemo(() => {
    const free = new Set<string>()
    for (const b of boxes) for (const p of b.ports) if (p.connectionId === null) free.add(`${nodeId(b.itemId)}/${handleId(p.portId)}`)
    return free
  }, [boxes])
  const isValidConnection = useCallback(
    (c: { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }) =>
      !(c.source === c.target && c.sourceHandle === c.targetHandle) &&
      freePorts.has(`${c.source}/${c.sourceHandle ?? ''}`) &&
      freePorts.has(`${c.target}/${c.targetHandle ?? ''}`),
    [freePorts],
  )

  const onConnectRef = useRef(onConnect)
  useEffect(() => {
    onConnectRef.current = onConnect
  }, [onConnect])
  // 端子の id（port-<id>）と node の id（item-<id>）から、結線の両端を読む
  const handleConnect = useCallback((c: Connection) => {
    const a = { item_id: itemIdOfNode(c.source), port_id: portIdOfHandle(c.sourceHandle) }
    const b = { item_id: itemIdOfNode(c.target), port_id: portIdOfHandle(c.targetHandle) }
    if (a.item_id === null || a.port_id === null || b.item_id === null || b.port_id === null) return
    onConnectRef.current({ item_id: a.item_id, port_id: a.port_id }, { item_id: b.item_id, port_id: b.port_id })
  }, [])

  // 引いている途中（マウスで引く、または、1 つ目の端子をタップした後）。つなげない端子を、見た目で分けるため
  const [connecting, setConnecting] = useState(false)
  const start = useCallback(() => setConnecting(true), [])
  const end = useCallback(() => setConnecting(false), [])

  return { isValidConnection, onConnect: handleConnect, connecting, start, end }
}
