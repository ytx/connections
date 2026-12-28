import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod/mini'
import { apiFetch, parse } from '../../api/client'
import { placeKeys } from '../keys'
import { GraphDiagram, type Graph, type Position } from '../types'

// 結線図の API（作る、名前を変える、消す、載せる、外す、図ごとの位置と線のずれの保存）。結線図の画面と一緒に、後から読み込む。
// サーバはキーの組がちょうど合うものだけを受けるので、決まったキーだけを書き出す

const DiagramBody = z.object({ diagram: GraphDiagram })

// 位置の本文（id、x、y だけ）
const rows = (positions: Position[]) => positions.map(({ id, x, y }) => ({ id, x, y }))

// 図を作る。1 つの場所に 20 枚まで（超えると 409 TOO_MANY）
export async function createDiagram(placeId: number, name: string): Promise<GraphDiagram> {
  return parse(DiagramBody, await apiFetch<unknown>(`/places/${placeId}/diagrams`, { method: 'POST', body: { name } })).diagram
}

export async function renameDiagram(diagramId: number, name: string): Promise<GraphDiagram> {
  return parse(DiagramBody, await apiFetch<unknown>(`/diagrams/${diagramId}`, { method: 'PUT', body: { name } })).diagram
}

// 図だけを消す（実物と結線は残る）
export async function deleteDiagram(diagramId: number): Promise<void> {
  await apiFetch<unknown>(`/diagrams/${diagramId}`, { method: 'DELETE' })
}

// 実物を図に載せる（1 回に 300 個まで）。すでに載っているものは、位置を変えずにそのまま
export async function putOnDiagram(diagramId: number, positions: Position[]): Promise<void> {
  await apiFetch<unknown>(`/diagrams/${diagramId}/items`, { method: 'POST', body: { items: rows(positions) } })
}

// 実物を図から外す（実物と結線は残る。載っていなければ 404）
export async function takeOffDiagram(diagramId: number, itemId: number): Promise<void> {
  await apiFetch<unknown>(`/diagrams/${diagramId}/items/${itemId}`, { method: 'DELETE' })
}

// 動かした実物の、その図の上の位置を、まとめて保存する（その図に載っていない実物があれば 422 で全部を取り消す）
export async function saveDiagramLayout(diagramId: number, positions: Position[]): Promise<void> {
  await apiFetch<unknown>(`/diagrams/${diagramId}/layout`, { method: 'PUT', body: { items: rows(positions) } })
}

// その図の、線の縦の線分のずれを保存する（connectionId は線の 1 つ目の結線、dx は図の座標の整数、−2000〜2000）。
// clear は、同じ線のほかの結線で、行を消すもの（同じ本文で dx 0 を送る。サーバは dx 0 の行を消す）
export async function saveLineShift(diagramId: number, connectionId: number, dx: number, clear: number[] = []): Promise<void> {
  const lines = [{ connection_id: connectionId, dx }, ...clear.map((id) => ({ connection_id: id, dx: 0 }))]
  await apiFetch<unknown>(`/diagrams/${diagramId}/lines`, { method: 'PUT', body: { lines } })
}

// 図を作った・名前を変えた後。graph の図を足す・差し替えてから（移った先ですぐ描けるように）、graph を古い扱いにする
export function afterDiagramSaved(client: QueryClient, placeId: number, diagram: GraphDiagram): Promise<void> {
  client.setQueryData<Graph>(placeKeys.graph(placeId), (g) => {
    if (!g) return g
    const exists = g.diagrams.some((d) => d.id === diagram.id)
    return { ...g, diagrams: exists ? g.diagrams.map((d) => (d.id === diagram.id ? diagram : d)) : [...g.diagrams, diagram] }
  })
  return client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
}

// 図を消した後。サーバと同じく、その図と、載っていた行と、線のずれの行を除いてから、graph を古い扱いにする
export function afterDiagramDeleted(client: QueryClient, placeId: number, diagramId: number): Promise<void> {
  client.setQueryData<Graph>(placeKeys.graph(placeId), (g) =>
    g
      ? {
          ...g,
          diagrams: g.diagrams.filter((d) => d.id !== diagramId),
          diagram_items: g.diagram_items.filter((r) => r.diagram_id !== diagramId),
          diagram_lines: g.diagram_lines.filter((r) => r.diagram_id !== diagramId),
        }
      : g,
  )
  return client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
}
