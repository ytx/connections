// 部屋と家具のフォームの、大きさ（cm の整数）の読み方と、範囲の外のときの文（サーバの RoomInput::size と同じ文）

// 全角の数字も受ける。整数で、範囲の中だけ。ほかは null
export function parseCm(raw: string, min: number, max: number): number | null {
  const s = raw.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return n >= min && n <= max ? n : null
}

export const sizeMessage = (min: number, max: number) => `${min} から ${max} の整数（cm）で入れてください`
