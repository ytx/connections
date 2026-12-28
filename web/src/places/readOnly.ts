import { createContext, useContext } from 'react'

// 図の画面の「読み取り専用」の形（設計書 5.19。公開リンクの画面と、通信がないときの画面で使う）。
// true のとき、図の画面の部品は、変える操作（足す、載せる、外す、動かす、つなぐ、直す、消す、管理）を描かない（CSS で隠さない）。
// 図を動かす・拡大する・全体を収める・選ぶ・詳細を読む・並べ替える・種類で絞る・図を切り替える、はできる。
// 開いただけ・選んだだけ・図を動かしただけでは、書き込みの要求（GET 以外）を送らない
export const ReadOnlyContext = createContext(false)

export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext)
}
