import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { diagramPath } from '../places/diagram/paths'
import { planPath } from '../places/plan/paths'

// 最後に開いていた図（設計書 5.14）。図か部屋の id は、入口を開いたとき・無い図のときは null
export type Last = { place: number; view: 'diagram' | 'plan'; id: number | null }

const KEY = 'cx.last'

// Landing から最後の図へ送ったことの印（履歴の state のキー）。送り先の図・部屋が消えていたら、図のページが、その場所の入口へ移す
export const FROM_LANDING = 'cxLanding'

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

// 覚えた図を読む。無い、壊れた JSON、知らない形、読めないときは null
export function readLast(): Last | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
    const o = v as Record<string, unknown>
    if (!isId(o.place) || (o.view !== 'diagram' && o.view !== 'plan') || !(o.id === null || isId(o.id))) return null
    return { place: o.place, view: o.view, id: o.id }
  } catch {
    return null
  }
}

// 覚える。覚えられない（localStorage が使えない）ときは、何もしない
export function writeLast(l: Last): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ place: l.place, view: l.view, id: l.id }))
  } catch {
    // 覚えられないときは、次に開いたとき、いちばん新しい場所へ着く
  }
}

// 消した場所を忘れる（覚えた図が、その場所のときだけ）。使えないときは、何もしない
export function forgetLast(placeId: number): void {
  try {
    if (readLast()?.place === placeId) localStorage.removeItem(KEY)
  } catch {
    // 読めなければ、次に開いたとき、Landing が一覧に無い場所として扱う
  }
}

// 覚えた図の行き先（id が null なら、その見方の入口）
export function lastPath(l: Last): string {
  return l.view === 'diagram' ? diagramPath(l.place, l.id ?? undefined) : planPath(l.place, l.id ?? undefined)
}

// 図の画面が開けたとき（場所が読めたとき）に、その図を覚える。null の間は書かない（前の値も消さない）
export function useRememberLast(l: Last | null): void {
  const place = l?.place ?? null
  const view = l?.view ?? null
  const id = l?.id ?? null
  useEffect(() => {
    if (place !== null && view !== null) writeLast({ place, view, id })
  }, [place, view, id])
}

// 送られた図・部屋が開けたら、Landing の印（FROM_LANDING）を、いまの履歴の項目から外す
// （残すと、後でその図が消えたとき、「見つかりません」を出さずに、黙って入口へ移ってしまう）。
// 同じ URL（検索の値、# を含む）へ置き換える。ほかの state（モーダルの印など）は残す
export function useDropLandingMark(opened: boolean): void {
  const location = useLocation()
  const navigate = useNavigate()
  const state = location.state as Record<string, unknown> | null
  const marked = opened && state?.[FROM_LANDING] === true
  useEffect(() => {
    if (!marked) return
    const rest = Object.fromEntries(Object.entries(state ?? {}).filter(([k]) => k !== FROM_LANDING))
    void navigate(location.pathname + location.search + location.hash, { replace: true, state: Object.keys(rest).length > 0 ? rest : null })
  }, [marked, state, navigate, location.pathname, location.search, location.hash])
}
