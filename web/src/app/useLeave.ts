import { useMutation, useQueryClient } from '@tanstack/react-query'
import { disableGoogleAutoSelect } from '../auth/google'
import { markSignedOut } from './queryClient'

// ログアウトと退会の後始末（同じ）。前の利用者のデータは、App が捨てる。
// アカウントのページと、図の画面の全体のメニュー（ログアウト）で使う
export function useLeave() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: () => {
      disableGoogleAutoSelect()
      markSignedOut(client)
    },
  })
}
