import { useMutation, useQueryClient } from '@tanstack/react-query'
import { markSignedOut } from './queryClient'

// 退会の後始末。前の利用者のデータは、App が捨てる。設定のモーダルで使う
// 送信中かを、ほかの部品（設定のモーダルの閉じるボタン）から見るためのキー
export const leaveKey = ['leave'] as const

export function useLeave() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: leaveKey,
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: () => markSignedOut(client),
  })
}
