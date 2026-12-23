import { useQuery } from '@tanstack/react-query'
import { fetchMe } from '../api/session'

// いまの利用者（ログインしていなければ user は null）と、ログインの設定
export const meKey = ['me'] as const

export function useMe() {
  return useQuery({ queryKey: meKey, queryFn: () => fetchMe() })
}
