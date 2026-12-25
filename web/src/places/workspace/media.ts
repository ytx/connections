import { useSyncExternalStore } from 'react'

// 幅 768 px 未満では、左のパネルを、下から引き出す形にする（index.css の @media と同じ境目）
export const SHEET_QUERY = '(max-width: 767.98px)'

// いま、下から引き出す形の幅か（matchMedia の無い所では、横に置く形）
export function isSheet(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(SHEET_QUERY).matches
}

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(SHEET_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

// 幅が境目をまたいだら、描き直す
export function useSheet(): boolean {
  return useSyncExternalStore(subscribe, isSheet)
}
