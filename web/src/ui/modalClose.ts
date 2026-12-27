import { createContext, useContext } from 'react'

// Modal の中から、閉じるボタンと同じ道で閉じる（busy なら閉じない。guard が真なら、書きかけを確かめる）。
// action を渡すと、閉じる代わりに、その動きを同じ道で行う（書きかけを確かめてから、別のモーダルへ移る、など）。
// Modal の外では null
export type RequestClose = (action?: () => void) => void
export const ModalClose = createContext<RequestClose | null>(null)

export function useRequestClose(): RequestClose | null {
  return useContext(ModalClose)
}
