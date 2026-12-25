import { parseSize } from '../../definitions/form'

// サーバの決まり（PlacementInput::MAX_HEIGHT、HEIGHT_MESSAGE）
export const MAX_HEIGHT = 500
export const HEIGHT_MESSAGE = `高さは 0 から ${MAX_HEIGHT} の数（cm、小数は 1 桁まで）で入れてください`

// 床からの高さ。空は null（指定なし）。0〜500 で、小数は 1 桁まで。ほかは undefined
export function parseHeight(raw: string): number | null | undefined {
  const n = parseSize(raw)
  if (n === null || n === undefined) return n
  if (n < 0 || n > MAX_HEIGHT || Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) return undefined
  return Math.round(n * 10) / 10
}
