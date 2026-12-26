import { useCallback, useEffect, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'

// 図のページの上に開くモーダル（設計書 5.14）。開閉は URL の ?m= に持つ
export type ModalState =
  | { kind: 'places' }
  | { kind: 'settings' }
  | { kind: 'def-new' }
  | { kind: 'def'; id: number }
  | { kind: 'def-edit'; id: number }
  | { kind: 'def-merge'; id: number }

const PARAM = 'm'
// open で開いた履歴の印（location.state）。この印があれば、close は 1 つ戻る
const OPENED = 'cxModal'

// ?m= の値を読む。知らない値・読めない値は null（id は正の整数だけ。先頭の 0、指数、小数は読まない）
export function parseModal(value: string | null): ModalState | null {
  if (value === 'places' || value === 'settings' || value === 'def-new') return { kind: value }
  const m = /^(def|def-edit|def-merge):([1-9][0-9]*)$/.exec(value ?? '')
  if (!m) return null
  const id = Number(m[2])
  if (!Number.isSafeInteger(id)) return null
  return { kind: m[1] as 'def' | 'def-edit' | 'def-merge', id }
}

export function formatModal(m: ModalState): string {
  return 'id' in m ? `${m.kind}:${m.id}` : m.kind
}

// 検索の値を、: をそのままにして書く（?m=def:12 を読みやすく）
function searchOf(params: URLSearchParams): string {
  const s = params.toString().replace(/%3A/gi, ':')
  return s ? `?${s}` : ''
}

type Where = { pathname: string; search: string; hash: string }

// ?m= を替えた URL（ほかの検索の値と、# は残す）。m が null なら外す
function urlOf(where: Where, m: ModalState | null): string {
  const params = new URLSearchParams(where.search)
  if (m) params.set(PARAM, formatModal(m))
  else params.delete(PARAM)
  return where.pathname + searchOf(params) + where.hash
}

// ?m= だけを外した URL（ログアウト・退会の後に、App が使う）
export function withoutModal(where: Where): string {
  return urlOf(where, null)
}

// to（パスと検索の値と #）に、search の ?m= を付けて返す（読める値のときだけ。to に ?m= があれば、そちらを残す）。
// 最後の図へ送るとき（Landing）と、図の入口から最初の図へ移るときに、開いていたモーダルを落とさないために使う
export function carryModal(to: string, search: string): string {
  const m = parseModal(new URLSearchParams(search).get(PARAM))
  if (!m) return to
  const sharp = to.indexOf('#')
  const hash = sharp === -1 ? '' : to.slice(sharp)
  const rest = sharp === -1 ? to : to.slice(0, sharp)
  const at = rest.indexOf('?')
  const path = at === -1 ? rest : rest.slice(0, at)
  const params = new URLSearchParams(at === -1 ? '' : rest.slice(at))
  if (params.has(PARAM)) return to
  params.set(PARAM, formatModal(m))
  return path + searchOf(params) + hash
}

// 閉じる処理を送ったときの location（ルーターの location の値。移るたびに新しい値になる）。
// 戻る処理（history.go(-1)）は非同期なので、location が変わるまでの 2 度目の close を無視する
// （Esc の連打、閉じるボタンの 2 度押し、保存の成功と Esc が重なる、など。useModal を使う部品のどれから呼ばれても効くよう、モジュールに持つ。
// key で比べないのは、ルーターの外で積まれた履歴の key が、どれも "default" になるため）
let closingAt: object | null = null

export function useModal() {
  const location = useLocation()
  const navigate = useNavigate()
  const raw = new URLSearchParams(location.search).get(PARAM)
  const current = useMemo(() => parseModal(raw), [raw])

  const urlWith = useCallback(
    (m: ModalState | null) => urlOf({ pathname: location.pathname, search: location.search, hash: location.hash }, m),
    [location.pathname, location.search, location.hash],
  )

  // 知らない値は、無いものとして外す（履歴は足さない）
  useEffect(() => {
    if (raw !== null && current === null) void navigate(urlWith(null), { replace: true, state: location.state })
  }, [raw, current, navigate, urlWith, location.state])

  const opened = (location.state as Record<string, unknown> | null)?.[OPENED] === true

  // 開く。閉じているときは履歴を 1 つ足す（ブラウザの「戻る」で閉じる）。
  // 開いているときは置き換える（2 つ重ねない。閉じると、最初に開く前に戻る）
  const open = useCallback(
    (m: ModalState) => {
      if (current) void navigate(urlWith(m), { replace: true, state: location.state })
      else void navigate(urlWith(m), { state: { [OPENED]: true } })
    },
    [current, navigate, urlWith, location.state],
  )

  // 閉じる。open で開いたなら、開く前の履歴へ戻る。URL を直接開いたなら、?m= を外して置き換える（どちらも履歴を足さない）
  // 送った後、location が変わるまでの 2 度目は無視する（履歴を 2 つ戻らない）
  const close = useCallback(() => {
    if (closingAt === location) return
    closingAt = location
    if (opened) void navigate(-1)
    else void navigate(urlWith(null), { replace: true, state: location.state })
  }, [opened, navigate, urlWith, location])

  // モーダルを閉じて、別の URL（to。?m= を含めない）へ移る。閉じると移るを、1 度の移動で行う
  // （close の後に navigate を続けると、close の「戻る」が非同期なので、順が入れ替わったり、2 つ戻ったりする）。
  // open で開いたなら、モーダルの履歴を to で置き換える（「戻る」で、開く前の頁へ）。
  // URL で直接開いたなら、to を足す（「戻る」で、モーダルを開いた頁へ。その前の頁を消さない）。
  // close と同じく、送った後、location が変わるまでの 2 度目（close、leaveTo）は無視する
  const leaveTo = useCallback(
    (to: string) => {
      if (closingAt === location) return
      closingAt = location
      void navigate(to, { replace: opened })
    },
    [opened, navigate, location],
  )

  // モーダルを開いたまま、後ろの頁を to（?m= を含めない）に置き換える（いまの場所を消したとき）。
  // open の印は外す（後の close は、1 つ戻らずに、?m= を外して置き換える。close で、消えた頁へ戻らない）。
  // ただし、モーダルを開く前の履歴（消えた場所の図）は、ブラウザの「戻る」で残る（履歴の途中は書き換えられない）
  const moveBehind = useCallback(
    (to: string) => {
      if (closingAt === location) return
      // 移り終わる前（古い location）の close・leaveTo を無視する（close が 1 つ戻って、消えた頁へ着かないように）
      closingAt = location
      void navigate(carryModal(to, location.search), { replace: true })
    },
    [navigate, location],
  )

  const hrefFor = useCallback((m: ModalState) => urlWith(m), [urlWith])

  return { current, open, close, hrefFor, leaveTo, moveBehind }
}
