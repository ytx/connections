import type { Item } from '../types'

// 配置図のケーブルの長さの目安。直線距離は画面で計算する（サーバには持たない）

export const SHORT_TEXT = '足りないかもしれません'

// 2 つの実物の中心どうしの直線距離（cm、小数 1 桁に丸める）。
// 両方の高さが入っているときだけ、高さの差を含める。位置が無い実物は 0 として扱う（呼ぶ側が、置いた実物だけを渡す）
export function distanceCm(a: Item, b: Item): number {
  const dx = (a.plan_x_cm ?? 0) - (b.plan_x_cm ?? 0)
  const dy = (a.plan_y_cm ?? 0) - (b.plan_y_cm ?? 0)
  const dz = a.height_cm !== null && b.height_cm !== null ? a.height_cm - b.height_cm : 0
  return Math.round(Math.hypot(dx, dy, dz) * 10) / 10
}

// 長さが距離より短いときだけ「足りないかもしれない」。長さが分からなければ知らせない
export function isShort(length_cm: number | null, distance_cm: number): boolean {
  return length_cm !== null && length_cm < distance_cm
}
