import { useSyncExternalStore } from 'react'

// 幅 768 px 未満では、左のパネルを、下から引き出す形にする（index.css の @media と同じ境目）
export const SHEET_QUERY = '(max-width: 767.98px)'
// マウスなどの、細かく指せる道具がある（指だけの端末では偽）
export const FINE_POINTER_QUERY = '(any-pointer: fine)'

// 問い合わせが当たっているか（matchMedia の無い所では偽）
function matches(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

function subscribeTo(query: string) {
  return (onChange: () => void) => {
    if (typeof window.matchMedia !== 'function') return () => {}
    const list = window.matchMedia(query)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }
}

// いま、下から引き出す形の幅か（matchMedia の無い所では、横に置く形）
export function isSheet(): boolean {
  return matches(SHEET_QUERY)
}

const subscribeSheet = subscribeTo(SHEET_QUERY)
const subscribeFine = subscribeTo(FINE_POINTER_QUERY)
const isFinePointer = () => matches(FINE_POINTER_QUERY)

// 幅が境目をまたいだら、描き直す
export function useSheet(): boolean {
  return useSyncExternalStore(subscribeSheet, isSheet)
}

// マウスなどの細かく指せる道具があるか（つないだ・外したら、描き直す）。結線図の、線の端を掴む所は、これが真のときだけ出す
export function useFinePointer(): boolean {
  return useSyncExternalStore(subscribeFine, isFinePointer)
}
