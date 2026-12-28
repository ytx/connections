import { titleOf } from '../../definitions/format'
import type { Summary } from '../../definitions/types'

// 一覧の上の入力（AddBox）の候補の、3 つの群（設計書 5.17「入力と候補」）。
// rows は出す行、more は出さなかった行の数（「ほかに ○ 件。言葉を足して、絞ってください」）
export type Group = { rows: Summary[]; more: number }
export type Candidates = { mine: Group; generic: Group; others: Group }

// 言葉を打っているときの、1 つの群に出す行の数
export const GROUP_LIMIT = 5

// 比べる形：全角と半角（NFKC）、大文字と小文字を区別しない
const fold = (s: string) => s.normalize('NFKC').toLowerCase()

// 空白（全角の空白も）で区切った言葉。空の言葉は、無い
function wordsOf(q: string): string[] {
  return fold(q)
    .split(/\s+/)
    .filter((w) => w !== '')
}

// 言葉の全部を、題名（メーカー、型番、製品名）に含むか。言葉が無ければ真
export function matchesWords(d: Pick<Summary, 'maker' | 'model' | 'name'>, q: string): boolean {
  const text = fold(titleOf(d))
  return wordsOf(q).every((w) => text.includes(w))
}

const all = (rows: Summary[]): Group => ({ rows, more: 0 })
const limited = (rows: Summary[]): Group => ({ rows: rows.slice(0, GROUP_LIMIT), more: Math.max(0, rows.length - GROUP_LIMIT) })

// 候補を 3 つの群に分ける（純粋な関数）。mine は自分の定義の一覧（listMine）、catalog は「探す」の答え（searchCatalog）。
// 何も打っていない：自分の定義は全部、汎用は全部（catalog のうち generic）、みんなの定義は無し。
// 打っている：自分の定義は、言葉の全部を題名に含むもの。汎用とみんなの定義は、サーバの答え（同じ言葉で探したもの）を分けるだけ。
// どれも 5 件まで。みんなの定義には、自分の公開中の定義（mine）を入れない（自分の定義の群に出る）。取り込み済みの行も出す
export function addCandidates(mine: Summary[], catalog: Summary[], q: string): Candidates {
  const generic = catalog.filter((d) => d.generic && !d.mine)
  if (wordsOf(q).length === 0) return { mine: all(mine), generic: all(generic), others: all([]) }
  return {
    mine: limited(mine.filter((d) => matchesWords(d, q))),
    generic: limited(generic),
    others: limited(catalog.filter((d) => !d.generic && !d.mine)),
  }
}
