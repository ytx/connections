// 結線図の入口（図を指さないと、最初の図へ移る）と、1 枚の結線図のパス
export const diagramPath = (placeId: number, diagramId?: number) =>
  diagramId === undefined ? `/places/${placeId}` : `/places/${placeId}/diagrams/${diagramId}`
