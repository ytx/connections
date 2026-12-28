import { useQuery } from '@tanstack/react-query'
import { fetchHealth } from '../api/health'

// いま動いている版（/api/health の release）。案内の画面の下と、帯のメニューで、同じ問い合わせ
export function useRelease(): string | undefined {
  return useQuery({ queryKey: ['health'], queryFn: () => fetchHealth(), staleTime: Infinity }).data?.release
}
