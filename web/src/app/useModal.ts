import { useCallback, useEffect, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'

// 図のページの上に開くモーダル（設計書 5.14）。開閉は URL の ?m= に持つ。
// manage は、いま見ているほう（結線図か配置図）の、図・部屋の管理（作る、名前を変える、消す）。
// review は、管理者の「管理」（設計書 5.16）。defs は、メニューの「定義」（自分の定義の一覧と、探して取り込む。設計書 5.17）
export type ModalState =
  | { kind: 'places' }
  | { kind: 'review' }
  | { kind: 'settings' }
  | { kind: 'manage' }
  | { kind: 'defs' }
  | { kind: 'def-new' }
  | { kind: 'def'; id: number }
  | { kind: 'def-edit'; id: number }
  | { kind: 'def-merge'; id: number }

const PARAM = 'm'
// 差分のモーダル（def-merge）の相手の定義の id。?m= と一緒に付け外しする（差分のモーダルのときだけ残す）
const OTHER = 'other'
// モーダルに添える値（いまは、差分の相手だけ）
export type ModalExtra = { other?: number }
// open で開いた履歴の印（location.state）。この印があれば、close は 1 つ戻る
const OPENED = 'cxModal'
// stack で、ほかのモーダルの上に積んだ履歴の印（location.state）。閉じると、下のモーダルへ戻る
const STACKED = 'cxStacked'
// モーダルへ渡す値（履歴の state に足す。URL には入れない。登録のモーダルへの下書きなど）
type Carried = Record<string, unknown>
const stateOf = (state: unknown): Carried => (typeof state === 'object' && state !== null ? (state as Carried) : {})

// ?m= の値を読む。知らない値・読めない値は null（id は正の整数だけ。先頭の 0、指数、小数は読まない）
export function parseModal(value: string | null): ModalState | null {
  if (value === 'places' || value === 'settings' || value === 'manage' || value === 'review' || value === 'def-new' || value === 'defs') return { kind: value }
  const m = /^(def|def-edit|def-merge):([1-9][0-9]*)$/.exec(value ?? '')
  if (!m) return null
  const id = Number(m[2])
  if (!Number.isSafeInteger(id)) return null
  return { kind: m[1] as 'def' | 'def-edit' | 'def-merge', id }
}

// id の文字（URL の :id、?other= など）を、モーダルと同じ決まりで読む（正の整数だけ。ほかは null）
export function parseModalId(raw: string | null | undefined): number | null {
  const m = parseModal(`def:${raw ?? ''}`)
  return m && 'id' in m ? m.id : null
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

// ?m= を替えた URL（ほかの検索の値と、# は残す）。m が null なら外す。
// 差分の相手（other）は、m が差分のモーダルで、extra に指定があるときだけ付ける（ほかは外す）
function urlOf(where: Where, m: ModalState | null, extra: ModalExtra = {}): string {
  const params = new URLSearchParams(where.search)
  params.delete(OTHER)
  if (m) params.set(PARAM, formatModal(m))
  else params.delete(PARAM)
  if (m?.kind === 'def-merge' && extra.other !== undefined) params.set(OTHER, String(extra.other))
  return where.pathname + searchOf(params) + where.hash
}

// ?m= だけを外した URL（ログアウト・退会の後に、App が使う）
export function withoutModal(where: Where): string {
  return urlOf(where, null)
}

// to（パスと検索の値と #）に、search の ?m= を付けて返す（読める値のときだけ。to に ?m= があれば、そちらを残す）。
// 最後の図へ送るとき（Landing）と、図の入口から最初の図へ移るときに、開いていたモーダルを落とさないために使う。
// leaveManage なら、管理のモーダル（manage）は運ばない（図の入口から最初の図へ移るとき：管理のモーダルで作った後の
// 「閉じて、作った図へ移る」と、graph が先に直って起きる入口の移動が競うと、閉じたはずのモーダルが、移った先で開き直るため）
export function carryModal(to: string, search: string, { leaveManage = false }: { leaveManage?: boolean } = {}): string {
  const from = new URLSearchParams(search)
  const m = parseModal(from.get(PARAM))
  if (!m || (leaveManage && m.kind === 'manage')) return to
  const sharp = to.indexOf('#')
  const hash = sharp === -1 ? '' : to.slice(sharp)
  const rest = sharp === -1 ? to : to.slice(0, sharp)
  const at = rest.indexOf('?')
  const path = at === -1 ? rest : rest.slice(0, at)
  const params = new URLSearchParams(at === -1 ? '' : rest.slice(at))
  if (params.has(PARAM)) return to
  params.set(PARAM, formatModal(m))
  // 差分のモーダルは、相手の指定も一緒に運ぶ
  const other = from.get(OTHER)
  if (m.kind === 'def-merge' && other !== null) params.set(OTHER, other)
  return path + searchOf(params) + hash
}

// 最後に stack で積んだときの、下の履歴の項目の key（下のモーダルが、無くなるときに、積んだためか（戻ってくるか）を知るため）
let stackedFrom: string | null = null
export function lastStackedFrom(): string | null {
  return stackedFrom
}

// いまのモーダルが、ほかのモーダルの上に積んで開いたもの（stack）か。swap で移っても、印は残る
export function isStacked(state: unknown): boolean {
  return stateOf(state)[STACKED] === true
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
    (m: ModalState | null, extra?: ModalExtra) => urlOf({ pathname: location.pathname, search: location.search, hash: location.hash }, m, extra),
    [location.pathname, location.search, location.hash],
  )

  // 知らない値は、無いものとして外す（履歴は足さない）
  useEffect(() => {
    if (raw !== null && current === null) void navigate(urlWith(null), { replace: true, state: location.state })
  }, [raw, current, navigate, urlWith, location.state])

  const opened = (location.state as Record<string, unknown> | null)?.[OPENED] === true

  // 開く。閉じているときは履歴を 1 つ足す（ブラウザの「戻る」で閉じる）。
  // 開いているときは置き換える（2 つ重ねない。閉じると、最初に開く前に戻る）。
  // carried は、履歴の state に足して、開いたモーダルへ渡す値（受け取った側が、読んだ後に消す）
  const open = useCallback(
    (m: ModalState, extra?: ModalExtra, carried?: Carried) => {
      if (current) void navigate(urlWith(m, extra), { replace: true, state: carried ? { ...stateOf(location.state), ...carried } : location.state })
      else void navigate(urlWith(m, extra), { state: { [OPENED]: true, ...carried } })
    },
    [current, navigate, urlWith, location.state],
  )

  // モーダルからモーダルへ（内容 → 直す、保存の後 → 内容、など）。?m= を置き換える（履歴を足さない。open の印は残す）。
  // どこまで進んでも、close 1 度で、開く前の頁へ戻る。
  // close・leaveTo を送った後、移り終わる前の swap は無視する（閉じたモーダルを開き直さない）。
  // swap 自身は見張りに入らない（swap の直後の close は効く）
  const swap = useCallback(
    (m: ModalState, extra?: ModalExtra, carried?: Carried) => {
      if (closingAt === location) return
      void navigate(urlWith(m, extra), { replace: true, state: carried ? { ...stateOf(location.state), ...carried } : location.state })
    },
    [navigate, urlWith, location],
  )

  // いまのモーダルの上に、次のモーダルを積む（履歴を 1 つ足す）。閉じる・ブラウザの「戻る」で、いまのモーダルへ戻る
  // （「定義」のモーダルの行から、定義のモーダルを開くとき）。1 度に描くモーダルは 1 つなので、下のモーダルは、戻ったときに作り直す。
  // モーダルが閉じているときは、open と同じ。close・leaveTo を送った後、移り終わる前は無視する
  const stack = useCallback(
    (m: ModalState, extra?: ModalExtra) => {
      if (closingAt === location) return
      stackedFrom = current ? location.key : null
      void navigate(urlWith(m, extra), { state: current ? { [OPENED]: true, [STACKED]: true } : { [OPENED]: true } })
    },
    [current, navigate, urlWith, location],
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

  const hrefFor = useCallback((m: ModalState, extra?: ModalExtra) => urlWith(m, extra), [urlWith])

  return { current, open, swap, stack, close, hrefFor, leaveTo, moveBehind }
}
