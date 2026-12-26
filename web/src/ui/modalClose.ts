import { createContext, useContext } from 'react'

// Modal の中から、閉じるボタンと同じ道で閉じる（busy なら閉じない。guard が真なら、書きかけを確かめる）。
// Modal の外では null
export const ModalClose = createContext<(() => void) | null>(null)

export function useRequestClose(): (() => void) | null {
  return useContext(ModalClose)
}
