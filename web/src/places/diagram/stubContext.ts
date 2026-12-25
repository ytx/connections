import { createContext } from 'react'
import type { Stub } from './model'

// 図（Diagram）が、箱の中の相手の印（OnOtherDiagram の StubMark）へ渡すもの：印を押したとき（選ぶ）と、いま選んでいる印の key
export const StubContext = createContext<{ pick: (key: string) => void; selected: string | null }>({ pick: () => {}, selected: null })

// 印の読み上げの名前と、選んだときの見出し（図の中のボタンと、「選択」で同じ）
export const stubName = (stub: Stub) => `この図に無い相手: ${stub.other.title}`
