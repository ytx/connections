import { useMutation, useQueryClient } from '@tanstack/react-query'
import { disableGoogleAutoSelect } from '../auth/google'
import { markSignedOut } from './queryClient'

// ログアウトと退会の後始末（同じ）。前の利用者のデータは、App が捨てる。
// アカウントのページと、図の画面の全体のメニュー（ログアウト）で使う
// 送信中かを、ほかの部品（設定のモーダルの閉じるボタン）から見るためのキー
export const leaveKey = ['leave'] as const

export function useLeave() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: leaveKey,
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: () => {
      disableGoogleAutoSelect()
      markSignedOut(client)
    },
  })
}
