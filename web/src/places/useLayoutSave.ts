import { layoutPositions, type Move } from './diagram/model'
import { saveDiagramLayout } from './diagram/diagramApi'
import type { Graph, Position } from './types'
import { useGraphSave } from './useGraphSave'

// 1 枚の結線図の、動かした実物の位置（送り先の図も持つ。図を切り替えた後に、前の図の位置が新しい図へ送られないように）
type DiagramLayout = { diagramId: number; positions: Position[] }

// graph の、その図の上の実物の位置を書き換える（ほかの図と、ほかは、そのまま）
function withPositions(graph: Graph, { diagramId, positions }: DiagramLayout): Graph {
  const byId = new Map(positions.map((p) => [p.id, p]))
  return {
    ...graph,
    diagram_items: graph.diagram_items.map((row) => {
      const p = row.diagram_id === diagramId ? byId.get(row.item_id) : undefined
      return p ? { ...row, x: p.x, y: p.y } : row
    }),
  }
}

// 結線図の箱の位置の保存（PUT /diagrams/{id}/layout）と、graph の取り直しの時期（useGraphSave）。
// onMove は、送り先の図を引数で受ける（呼ぶ側の図が、その時点の図の id を渡す）。
// ログインの切れ以外の失敗では onFailed を呼ぶ（図が別の画面で消されていないかを確かめる）。
export function useLayoutSave(placeId: number, onFailed?: () => void) {
  const { mutate, failed, variables, refresh, dismiss } = useGraphSave<DiagramLayout>(placeId, {
    send: ({ diagramId, positions }) => saveDiagramLayout(diagramId, positions),
    apply: withPositions,
    previous: (graph, { diagramId, positions }) => ({
      diagramId,
      positions: (graph?.diagram_items ?? [])
        .filter((row) => row.diagram_id === diagramId && positions.some((p) => p.id === row.item_id))
        .map(({ item_id, x, y }) => ({ id: item_id, x, y })),
    }),
    onFailed,
  })
  const onMove = (diagramId: number, moves: Move[]) => mutate({ diagramId, positions: layoutPositions(moves) })
  // 保存できなかった図（ログインの切れは除く。無ければ null）。知らせは、その図を見ている間だけ出す。
  // 図を切り替えたら、ページが dismiss で消す（戻ってきたときに、古い失敗の文を出し直さない）
  const failedOn = failed && variables ? variables.diagramId : null
  return { onMove, failedOn, refresh, dismissFailure: dismiss }
}
