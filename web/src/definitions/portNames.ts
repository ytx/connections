// 名前の無いポートの名前（設計書 5.3）。作った名前は保存しない。名前を作る処理は、画面の中でここだけに持つ
import { directionWord } from './directionWords'
import { shapeLabel } from './portShapes'
import type { Direction } from './types'

type NamedPort = { label: string; shape: string; direction: Direction }

// 名前が無いときの名前（番号なし）。形の表示名と、向きが指定なしでなければ、空白と向きの言葉
function baseName({ shape, direction }: NamedPort): string {
  const s = shapeLabel(shape)
  return direction === 'none' ? s : [s, directionWord(shape, direction)].filter((t) => t !== '').join(' ')
}

// 1 つの定義のポートの並びの、表示する名前（引数と同じ長さ、同じ順）。
// 名前があれば、その名前（前後の空白を除く）。無ければ、形と向きから作る。
// 名前が無く、形と向きが同じポートが 2 つ以上あれば、並びの順に、空白と番号（1 から）を付ける。
// 利用者が付けた名前と重なっても、何もしない
export function portNames(ports: readonly NamedPort[]): string[] {
  const unnamed = (p: NamedPort) => p.label.trim() === ''
  const groupKey = (p: NamedPort) => `${p.shape}\u0000${p.direction}`
  const counts = new Map<string, number>()
  for (const p of ports) if (unnamed(p)) counts.set(groupKey(p), (counts.get(groupKey(p)) ?? 0) + 1)
  const seen = new Map<string, number>()
  return ports.map((p) => {
    if (!unnamed(p)) return p.label.trim()
    const key = groupKey(p)
    const base = baseName(p)
    // 形をまだ選んでいない行（定義の入力の途中）は、作る名前が無い
    if (base === '' || (counts.get(key) ?? 0) < 2) return base
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return `${base} ${n}`
  })
}
