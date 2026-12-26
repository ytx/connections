// ポートの向きを表す言葉（設計書 5.3）。保存する値は none、in、out の 3 つのまま、言葉だけを形で変える。
// 言葉の対応は、画面の中でここだけに持つ。
// USB と電源の仲間は、places/families.ts の usb、power と同じ集合（directionWords.test.ts が見張る）。
// families.ts は図と一緒に後から読み込むので、ここからは import しない
import type { Direction } from './types'

export const USB_SHAPES: ReadonlySet<string> = new Set(['usb-a', 'usb-b', 'usb-c', 'usb-micro-b', 'usb-mini-b', 'lightning'])
export const POWER_SHAPES: ReadonlySet<string> = new Set(['ac', 'iec-c13-c14', 'iec-c5-c6', 'iec-c7-c8', 'dc-barrel'])

const NONE_WORD = '指定なし'
const USB_WORDS = { out: 'ホスト', in: 'デバイス' } as const
const POWER_WORDS = { out: '給電', in: '受電' } as const
const OTHER_WORDS = { out: '出力', in: '入力' } as const

function wordsOf(shape: string): { out: string; in: string } {
  if (USB_SHAPES.has(shape)) return USB_WORDS
  if (POWER_SHAPES.has(shape)) return POWER_WORDS
  return OTHER_WORDS
}

// 形に合った向きの言葉。指定なしは、どの形でも「指定なし」。知らない形は「出力」「入力」
export function directionWord(shape: string, direction: Direction): string {
  return direction === 'none' ? NONE_WORD : wordsOf(shape)[direction]
}

// 同じ向きどうしをつないだ線の、警告の言葉。両端の言葉が同じならその言葉、違えば「出力」か「入力」
export function clashWord(shapeA: string, shapeB: string, direction: 'in' | 'out'): string {
  const a = directionWord(shapeA, direction)
  return a === directionWord(shapeB, direction) ? a : OTHER_WORDS[direction]
}
