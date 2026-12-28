import { createContext } from 'react'
import type { Line } from './model'

// 図（Diagram）が、線（CableEdge）へ渡すもの：線のずれを保存する関数（useDiagramActions の shiftLine）。
// 終わったら（うまくいっても、失敗しても）解決する。無ければ（null）、線のハンドルを出さない
export type ShiftLine = (line: Line, dx: number) => Promise<unknown>
export const LineShiftContext = createContext<ShiftLine | null>(null)
