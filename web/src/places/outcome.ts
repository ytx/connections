// 画面の保存の操作（結線図、配置図）の結果の形と、失敗の文のまとめ方

// 操作の結果。失敗のときは、欄の誤り（422 の fields）と、上に出す文。
// closed は、ページの側で扱った誤り（404、409 PORT_TAKEN、ログインの切れ）。開いている欄やパネルは閉じてよい
export type Outcome = { ok: true } | { ok: false; fields: Record<string, string>; top: string | null; closed: boolean }

// 404 の文（結線図と配置図で同じ）。部屋そのものが無くなっていて、配置図の入口へ移るときは ROOM_GONE_TEXT、
// 結線図そのものが無くなっていて、結線図の入口へ移るときは DIAGRAM_GONE_TEXT
export const NOT_FOUND_TEXT = '見つかりません。ほかの画面で消された可能性があります'
export const ROOM_GONE_TEXT = '部屋が見つかりません。ほかの画面で消された可能性があります'
export const DIAGRAM_GONE_TEXT = '結線図が見つかりません。ほかの画面で消された可能性があります'

// 実物を作るときの TOO_MANY（結線図で置く、配置図で置く）。サーバの上限は Items::MAX_PER_PLACE
export const MAX_ITEMS = 300
export const TOO_MANY_ITEMS_TEXT = `この場所の実物は ${MAX_ITEMS} 個までです`

// 送らなかった（ほかの操作を送っている最中など）
export const SKIPPED: Outcome = { ok: false, fields: {}, top: null, closed: false }
// ページの側で扱った誤り
export const CLOSED: Outcome = { ok: false, fields: {}, top: null, closed: true }

// 失敗の文のうち、欄の近くに出していないもの（上の文と、置き場の無い欄の文）を 1 つの文にする。無ければ null
export function unplacedText(outcome: Outcome, placed: readonly string[] = []): string | null {
  if (outcome.ok) return null
  const rest = Object.entries(outcome.fields)
    .filter(([key]) => !placed.includes(key))
    .map(([, text]) => text)
  const texts = [outcome.top, ...rest].filter((t): t is string => t !== null && t !== '')
  return texts.length > 0 ? texts.join('。') : null
}
