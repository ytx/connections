import { useSyncExternalStore } from 'react'

// 定義のモーダルが閉じた後に、後ろ（左のパネルの「足す」）に出す知らせ（定義を消しました、など）。
// モーダルが開いている間、後ろの知らせは読み上げられない（#root が inert）。そこで、出す側（DefinitionsSection）が、
// モーダルが閉じた後（inert が外れた後）に showBehind を呼び、そのときに初めて「出す」状態にする（useShownBehind が文を返す）。
// 書いたときの道（図の URL の pathname）と違う所では出さずに捨てる（場所や図を替えた後に、古い知らせを出さない）。
// 出す側が無くなる（作り直す）と消す（dropShownBehind。1 度だけ出す）。
// 書いたときに出す側が 1 つも無ければ（「足す」のタブを開いていない。例：「選択」のタブのリンクから開いた定義を消した）、
// 捨てる（後から「足す」を開いたときに、古い知らせを出さない）
type Notice = { text: string; path: string | null; shown: boolean }
let notice: Notice | null = null
// いま出す側（DefinitionsSection）がいくつあるか（registerBehindPresenter で数える）
let presenters = 0
const listeners = new Set<() => void>()

function set(next: Notice | null) {
  notice = next
  for (const l of listeners) l()
}

// path：知らせを出す図の道（省くと、どこでも出す）。null で消す
export function tellBehind(text: string | null, path?: string): void {
  set(text === null || presenters === 0 ? null : { text, path: path ?? null, shown: false })
}

// 出す側が、作られたときに呼ぶ。戻り値は、無くなるときに呼ぶ関数（出した知らせも消す）
export function registerBehindPresenter(): () => void {
  presenters++
  return () => {
    presenters--
    dropShownBehind()
  }
}

// まだ出していない知らせを、いまの道で出す（道が違えば捨てる）
export function showBehind(path: string): void {
  if (notice === null || notice.shown) return
  set(notice.path === null || notice.path === path ? { ...notice, shown: true } : null)
}

// 出した知らせを消す（出す側を作り直すとき）
export function dropShownBehind(): void {
  if (notice?.shown) set(null)
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

// 知らせの文（出したかどうかによらない）
export function useBehindNotice(): string | null {
  return useSyncExternalStore(subscribe, () => notice?.text ?? null)
}

// 出した知らせの文
export function useShownBehind(): string | null {
  return useSyncExternalStore(subscribe, () => (notice?.shown ? notice.text : null))
}
