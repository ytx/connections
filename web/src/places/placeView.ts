// URL のパスから、いま見ている場所と図を読む（管理のモーダルが、どちらの図・部屋を扱うかに使う）。
// /places/{id}（結線図の入口）、/places/{id}/diagrams/{id}、/places/{id}/plan（配置図の入口）、/places/{id}/plan/{id}。
// 図のページでなければ null。id は正の整数だけ（読めない id のページは、ページの側が「見つかりません」を出す）
export type PlaceView = { placeId: number; view: 'diagram' | 'plan'; id: number | null }

const PATTERN = /^\/places\/([1-9][0-9]*)(?:\/diagrams\/([1-9][0-9]*)|\/plan(?:\/([1-9][0-9]*))?)?\/?$/

export function placeViewOf(pathname: string): PlaceView | null {
  const m = PATTERN.exec(pathname)
  if (!m) return null
  const placeId = Number(m[1])
  const plan = m[0].includes('/plan')
  const raw = plan ? m[3] : m[2]
  const id = raw === undefined ? null : Number(raw)
  if (!Number.isSafeInteger(placeId) || (id !== null && !Number.isSafeInteger(id))) return null
  return { placeId, view: plan ? 'plan' : 'diagram', id }
}
