import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

// index.css の色の変数を読み、明るい配色・暗い配色のそれぞれで、文字と地、線と地の明るさの比を確かめる（設計書 5.14）
const css = readFileSync(resolve(import.meta.dirname, '../index.css'), 'utf8')

type Scheme = 'light' | 'dark'

// 最初の `:root {…}` の中の変数を、名前 → 書いた値 で返す
function rootVars(): Map<string, string> {
  const m = /(^|\n):root\s*\{([^}]*)\}/.exec(css)
  if (!m) throw new Error('index.css に :root が見つかりません')
  const vars = new Map<string, string>()
  for (const d of m[2].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) vars.set(d[1], d[2].trim())
  return vars
}

// light-dark(a, b) の、一番上の段の , で 2 つに分ける
function splitTop(s: string): string[] {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (s[i] === ',' && depth === 0) return [s.slice(0, i).trim(), s.slice(i + 1).trim()]
  }
  return [s.trim()]
}

// 変数の値を、配色ごとの #rrggbb にする（var() をたどり、light-dark() を選ぶ）
function color(name: string, scheme: Scheme, vars = rootVars(), depth = 0): string {
  if (depth > 10) throw new Error(`${name} の参照が深すぎます`)
  const raw = vars.get(name)
  if (raw === undefined) throw new Error(`${name} が :root にありません`)
  const resolveValue = (v: string): string => {
    const ld = /^light-dark\((.*)\)$/.exec(v)
    if (ld) {
      const parts = splitTop(ld[1])
      if (parts.length !== 2) throw new Error(`${name} の light-dark() が読めません`)
      return resolveValue(parts[scheme === 'light' ? 0 : 1])
    }
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v)
    if (ref) return color(ref[1], scheme, vars, depth + 1)
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase()
    throw new Error(`${name} の値「${v}」が読めません`)
  }
  return resolveValue(raw)
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// 文字と地（4.5 以上）
const textPairs: [string, string][] = [
  ['--fg', '--bg'],
  ['--muted', '--bg'],
  ['--accent', '--bg'],
  ['--danger', '--bg'],
  ['--brand-ink', '--brand'],
  ['--danger-ink', '--danger-bg'],
]

// 線と地（3 以上）。図の中の選択の線と焦点の輪は --accent
const linePairs: [string, string][] = [
  ['--line', '--bg'],
  ['--accent', '--bg'],
  ['--danger', '--bg'],
]

describe.each(['light', 'dark'] as const)('色の比（%s）', (scheme) => {
  test.each(textPairs)('文字 %s と地 %s の比が 4.5 以上', (fg, bg) => {
    expect(ratio(color(fg, scheme), color(bg, scheme))).toBeGreaterThanOrEqual(4.5)
  })

  test.each(linePairs)('線 %s と地 %s の比が 3 以上', (fg, bg) => {
    expect(ratio(color(fg, scheme), color(bg, scheme))).toBeGreaterThanOrEqual(3)
  })
})

describe('色の値の置き場', () => {
  test('ロゴの色は、決めた値のまま（黄色の地 #ffb81c、上の文字 #1a1c22）', () => {
    expect(color('--brand', 'light')).toBe('#ffb81c')
    expect(color('--brand', 'dark')).toBe('#ffb81c')
    expect(color('--brand-ink', 'light')).toBe('#1a1c22')
    expect(color('--brand-ink', 'dark')).toBe('#1a1c22')
  })

  test('明るい・暗いで値が変わる変数は、どれも light-dark() の組で 1 度だけ書く', () => {
    for (const name of rootVars().keys()) {
      const defs = css.match(new RegExp(`${name}\\s*:`, 'g')) ?? []
      expect(defs, name).toHaveLength(1)
    }
  })

  test('配色は color-scheme だけで切り替える（端末の設定、data-theme の light・dark）', () => {
    expect(css).not.toMatch(/prefers-color-scheme/)
    expect(css).toMatch(/:root\s*\{[^}]*color-scheme:\s*light dark;/)
    for (const t of ['light', 'dark']) {
      const m = new RegExp(`:root\\[data-theme='${t}'\\]\\s*\\{([^}]*)\\}`).exec(css)
      expect(m, t).not.toBeNull()
      expect(m![1].trim()).toBe(`color-scheme: ${t};`)
    }
  })

  test('色の値を、:root の外に直接書かない（配色で変わらない色が混ざらないように）', () => {
    const body = css.replace(/(^|\n):root\s*\{[^}]*\}/, '')
    expect(body.match(/#[0-9a-f]{3,8}\b/gi) ?? []).toEqual([])
  })
})
