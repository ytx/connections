import { createContext } from 'react'

// 図（Diagram）が、箱の端子（ItemNode）へ渡すもの：選んでいる線の両端の端子（掴んで挿し直せる端）。
// その端子は、押しても何もしない（ふさがっている）ので、押した知らせを受けない（下にある、線の端を掴む所へ通す）
export const GrabContext = createContext<ReadonlySet<string>>(new Set())

export const grabKey = (itemId: number, portId: number) => `${itemId}/${portId}`
