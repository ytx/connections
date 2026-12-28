import { createContext, useContext, useMemo } from 'react'
import { diagramPath } from './diagram/paths'
import { useOnly, withOnly } from './families'
import { planPath } from './plan/paths'

// 場所の中の図（結線図と配置図）へのリンクの行き先。いまの絞り方（?only=）を引き継ぐ。
// 図と図の間のリンク・移り方（帯の切り替え、図や部屋のメニュー、入口からの移り、相手が載っている図、作った・消した後の移り）は、
// すべてこれで作る（リンクごとに ?only= を書かない）。場所の外へのリンク（場所の一覧、定義など）には使わない
export type PlacePaths = {
  diagram: (placeId: number, diagramId?: number) => string
  plan: (placeId: number, roomId?: number) => string
}

// 場所の図の道の土台（場所の番号 → 結線図の入口の道）。無ければ（null）、いつもの /places/{id}。
// 公開リンクの画面は (id) => '/s/{合言葉}' を渡す。図は「土台/diagrams/{id}」、配置図は「土台/plan」「土台/plan/{id}」
export const PlaceBaseContext = createContext<((placeId: number) => string) | null>(null)

export function usePlacePaths(): PlacePaths {
  const only = useOnly()
  const base = useContext(PlaceBaseContext)
  return useMemo(() => {
    if (base === null) {
      return {
        diagram: (placeId, diagramId) => withOnly(diagramPath(placeId, diagramId), only),
        plan: (placeId, roomId) => withOnly(planPath(placeId, roomId), only),
      }
    }
    return {
      diagram: (placeId, diagramId) => withOnly(diagramId === undefined ? base(placeId) : `${base(placeId)}/diagrams/${diagramId}`, only),
      plan: (placeId, roomId) => withOnly(roomId === undefined ? `${base(placeId)}/plan` : `${base(placeId)}/plan/${roomId}`, only),
    }
  }, [only, base])
}
